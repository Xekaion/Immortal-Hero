#!/usr/bin/env node
// 불멸의 바다: 이순신 — LocalForge 자산 파이프라인
// tools/concepts/*.png -> LocalForge(이미지->3D) -> public/assets/models/generated/*.glb + manifest.json
// Node 18+ 내장 fetch/FormData/Blob/crypto만 사용(외부 의존성 없음). 실행: node tools/forge_assets.mjs

import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const API = (process.env.LOCALFORGE_API || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const TOKEN = process.env.LOCALFORGE_API_TOKEN || '';
const POLL_MS = 1000;
const POLL_TIMEOUT_MS = Number(process.env.LOCALFORGE_POLL_TIMEOUT_MS || 30 * 60 * 1000);
const MAX_RETRY_429 = 30;
const RETRY_429_MS = 2000;

const here = path.dirname(fileURLToPath(import.meta.url));
const CONCEPT_DIR = path.join(here, 'concepts');
const OUT_DIR = path.resolve(here, '..', 'public', 'assets', 'models', 'generated');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256hex = (buf) => createHash('sha256').update(buf).digest('hex');
const log = (tag, msg) => console.log(`[${tag}] ${msg}`);

function withAuth(headers = {}) {
  return TOKEN ? { 'X-LocalForge-Token': TOKEN, ...headers } : { ...headers };
}

async function safeDetail(res) {
  try {
    const body = await res.json();
    return body?.detail ? String(body.detail) : JSON.stringify(body);
  } catch {
    return '(응답 본문 해석 불가)';
  }
}

// 429(대기열 가득참)는 Retry-After(기본 2초)만큼 기다렸다가 최대 30회 재시도한다.
async function apiFetch(url, opts = {}, tag = 'api') {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { ...opts, headers: withAuth(opts.headers || {}) });
    } catch (err) {
      throw new Error(`엔진 연결 실패 (${url}): ${err?.message || err}`);
    }
    if (res.status !== 429) return res;
    if (attempt > MAX_RETRY_429) {
      throw new Error(`429 재시도 한도(${MAX_RETRY_429}회) 초과 — 대기열이 계속 가득 참`);
    }
    const retryAfter = Number(res.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : RETRY_429_MS;
    log(tag, `대기열 가득 참(429) — ${waitMs / 1000}초 후 재시도 (${attempt}/${MAX_RETRY_429})`);
    await sleep(waitMs);
  }
}

async function checkHealth() {
  const res = await apiFetch(`${API}/health`, {}, 'health');
  if (!res.ok) throw new Error(`/health 응답 오류 (HTTP ${res.status}): ${await safeDetail(res)}`);
  return res.json();
}

async function submitJob(name, pngBuf) {
  const idemKey = `${name}-${sha256hex(pngBuf).slice(0, 12)}`;
  const form = new FormData();
  form.append('image', new Blob([pngBuf], { type: 'image/png' }), `${name}.png`);
  form.append('quality', 'draft');
  const res = await apiFetch(
    `${API}/v1/generations`,
    { method: 'POST', body: form, headers: { 'Idempotency-Key': idemKey } },
    name,
  );
  if (!res.ok) throw new Error(`작업 등록 실패 (HTTP ${res.status}): ${await safeDetail(res)}`);
  const job = await res.json();
  if (job.idempotency_replayed) log(name, `동일 콘텐츠 재요청 — 기존 작업 재사용 (id=${job.id})`);
  else log(name, `작업 등록됨 (id=${job.id}, Idempotency-Key=${idemKey})`);
  return job;
}

async function waitForJob(name, job) {
  const startedAt = Date.now();
  let cur = job;
  let lastLine = '';
  for (;;) {
    if (cur.status === 'succeeded') {
      log(name, '생성 성공 — 결과 다운로드 시작');
      return cur;
    }
    if (cur.status === 'failed' || cur.status === 'cancelled') {
      throw new Error(`작업 ${cur.status === 'failed' ? '실패' : '취소됨'}: ${cur.error || cur.stage || '원인 미상'}`);
    }
    const line = `진행 ${cur.progress ?? 0}% — ${cur.stage || cur.status}`;
    if (line !== lastLine) {
      log(name, line);
      lastLine = line;
    }
    if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
      throw new Error(`폴링 시간 초과(${Math.round(POLL_TIMEOUT_MS / 60000)}분)`);
    }
    await sleep(POLL_MS);
    const res = await apiFetch(`${API}/v1/generations/${job.id}`, {}, name);
    if (!res.ok) throw new Error(`상태 조회 실패 (HTTP ${res.status}): ${await safeDetail(res)}`);
    cur = await res.json();
  }
}

async function downloadAndVerify(name, job) {
  const outRes = await apiFetch(`${API}${job.model_url}`, {}, name);
  if (!outRes.ok) throw new Error(`GLB 다운로드 실패 (HTTP ${outRes.status}): ${await safeDetail(outRes)}`);
  const glb = Buffer.from(await outRes.arrayBuffer());
  const headerSha = (outRes.headers.get('x-checksum-sha256') || '').toLowerCase();

  const manRes = await apiFetch(`${API}${job.manifest_url}`, {}, name);
  if (!manRes.ok) throw new Error(`manifest 다운로드 실패 (HTTP ${manRes.status}): ${await safeDetail(manRes)}`);
  const jobManifest = await manRes.json();

  // 로컬 SHA-256 재계산 후 헤더 / 작업 상태 / manifest 값과 전부 대조
  const localSha = sha256hex(glb);
  const manifestSha = (jobManifest?.output?.sha256 || '').toLowerCase();
  const jobSha = (job.output_sha256 || '').toLowerCase();
  if (headerSha && headerSha !== localSha) {
    throw new Error(`checksum 불일치(X-Checksum-SHA256): ${headerSha} != ${localSha}`);
  }
  if (manifestSha && manifestSha !== localSha) {
    throw new Error(`checksum 불일치(manifest.output.sha256): ${manifestSha} != ${localSha}`);
  }
  if (jobSha && jobSha !== localSha) {
    throw new Error(`checksum 불일치(job.output_sha256): ${jobSha} != ${localSha}`);
  }
  if (glb.length < 12 || glb.toString('latin1', 0, 4) !== 'glTF') {
    log(name, '경고: GLB 매직 헤더(glTF)가 아님 — 파일은 저장하되 확인 필요');
  }
  log(name, `무결성 확인 완료 (sha256=${localSha.slice(0, 12)}..., ${glb.length.toLocaleString()} bytes)`);
  return { glb, sha256: localSha, jobManifest };
}

async function processConcept(fileName, healthBackend, entries, failed) {
  const name = path.basename(fileName, path.extname(fileName));
  try {
    const pngBuf = await readFile(path.join(CONCEPT_DIR, fileName));
    log(name, `콘셉트 업로드 (${(pngBuf.length / 1024).toFixed(1)} KiB, quality=draft)`);
    const job = await submitJob(name, pngBuf);
    const done = await waitForJob(name, job);
    const { glb, sha256, jobManifest } = await downloadAndVerify(name, done);

    const glbFile = `${name}.glb`;
    await writeFile(path.join(OUT_DIR, glbFile), glb);
    await writeFile(
      path.join(OUT_DIR, `${name}.manifest.json`),
      JSON.stringify(jobManifest, null, 2),
    );
    // src/core/assets.js 계약: entries[type] = { file, sha256, bytes, source }
    // source는 백엔드 이름('mock'|'trellis2') — trellis2일 때만 게임이 GLB를 채택한다.
    const source = jobManifest?.backend?.name || healthBackend || 'unknown';
    entries[name] = { file: glbFile, sha256, bytes: glb.length, source };
    log(name, `저장 완료 -> public/assets/models/generated/${glbFile} (source=${source})`);
  } catch (err) {
    failed[name] = String(err?.message || err);
    console.error(`[${name}] 실패: ${failed[name]} — 다음 항목 계속 진행`);
  }
}

async function main() {
  console.log('=== 불멸의 바다: 이순신 — LocalForge 자산 파이프라인 ===');
  console.log(`엔진 주소: ${API}${TOKEN ? ' (토큰 인증 사용)' : ''}`);

  let files;
  try {
    files = (await readdir(CONCEPT_DIR)).filter((f) => f.toLowerCase().endsWith('.png')).sort();
  } catch {
    console.error(`콘셉트 폴더가 없습니다: ${CONCEPT_DIR}`);
    console.error('먼저 tools/make_concepts.py 를 실행해 콘셉트 이미지를 생성하세요.');
    process.exit(1);
  }
  if (files.length === 0) {
    console.error(`콘셉트 PNG가 없습니다: ${CONCEPT_DIR} — 먼저 make_concepts.py 를 실행하세요.`);
    process.exit(1);
  }
  console.log(`콘셉트 ${files.length}개 발견: ${files.join(', ')}`);

  let health;
  try {
    health = await checkHealth();
  } catch (err) {
    console.error(`엔진 상태 확인 실패: ${err?.message || err}`);
    console.error('LocalForge 엔진이 127.0.0.1:8000 에서 실행 중인지 확인하세요.');
    process.exit(1);
  }
  console.log(`엔진 온라인 — 백엔드: ${health.backend}, 모델: ${health.model ?? '-'}`);

  await mkdir(OUT_DIR, { recursive: true });

  const entries = {};
  const failed = {};
  for (const fileName of files) {
    await processConcept(fileName, health.backend, entries, failed);
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    engineBackend: health.backend,
    entries,
  };
  if (Object.keys(failed).length > 0) summary.failed = failed;
  const summaryPath = path.join(OUT_DIR, 'manifest.json');
  await writeFile(summaryPath, JSON.stringify(summary, null, 2));

  const okCount = Object.keys(entries).length;
  const failCount = Object.keys(failed).length;
  console.log('');
  console.log(`요약: 성공 ${okCount} / 실패 ${failCount}`);
  console.log(`통합 manifest 기록: ${summaryPath}`);
  if (okCount > 0 && health.backend !== 'trellis2') {
    console.log('참고: mock 백엔드 결과는 게임에서 사용되지 않습니다(assets.js가 source===trellis2만 채택, 프로시저럴 함선으로 대체).');
  }
  process.exit(okCount > 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(`파이프라인 치명적 오류: ${err?.stack || err}`);
  process.exit(1);
});
