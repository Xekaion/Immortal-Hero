# 불멸의 바다: 이순신

임진왜란 4대 해전(옥포 → 한산도 → 명량 → 노량)을 다룬 싱글플레이 스토리 해전 게임.
Vite + Three.js 기반 웹 게임이며, 모든 3D 모델·이펙트·음악은 코드로 생성됩니다(외부 에셋 없음).
[Local-Forge](https://github.com/Xekaion/Local-Forge) 이미지→3D 파이프라인이 연동되어 있어
RTX 5090 PC에서는 실제 AI 생성 함선 모델로 교체할 수 있습니다.

## 실행

```powershell
npm install
npm run dev
```

출력된 주소(기본 http://localhost:5173)를 브라우저에서 엽니다.

## 조작

| 키 | 동작 |
| --- | --- |
| W / S | 돛 올리기·내리기 (3단) |
| A / D | 조타 |
| 마우스 이동 | 조준 (해수면의 조준점) |
| 좌클릭 | 조준점 방향 현측 일제사격 |
| Q / E | 좌현 / 우현 강제 일제사격 |
| Space | 함수포 발사 (거북선: 충각 돌진) |
| Shift | 특수 명령 (한산도: 학익진 전개) |
| C | 시점 전환 (추격 / 전술) |
| Esc | 일시정지 / 대사 전체 스킵 |

## 게임 구성

- **프롤로그** — 1591년 전라좌수사 부임, 거북선 건조
- **옥포 해전** (1592.5) — 첫 승전. 기본 전투 훈련
- **한산도 대첩** (1592.7) — 거북선 지휘, Shift로 학익진 일제사격
- **명량 해전** (1597.9) — 13척 대 133척. 울돌목 조류가 전투 중 반전됨
- **노량 해전** (1598.11) — 야간 최종전과 엔딩
- 진행은 localStorage에 자동 저장됩니다.

## LocalForge 3D 에셋 파이프라인

게임은 기본적으로 프로시저럴 함선 모델(판옥선·거북선·세키부네·아타케부네·고바야)을 사용합니다.
`tools/` 파이프라인으로 콘셉트 이미지에서 실제 3D 모델(GLB)을 생성해 교체할 수 있습니다.

### 1) 콘셉트 이미지 생성

```powershell
C:\repos\Local-Forge-main\engine\.venv\Scripts\python.exe tools\make_concepts.py
```

`tools/concepts/*.png` (1024×1024, 함선별 측면 일러스트)가 생성됩니다.
직접 그린 콘셉트 아트로 교체해도 됩니다(파일명 = 함종 키).

### 2) LocalForge 엔진 실행

```powershell
$env:LOCALFORGE_BACKEND = "mock"   # RTX 5090 PC에서는 "trellis2"
C:\repos\Local-Forge-main\engine\.venv\Scripts\python.exe -m uvicorn app:app --app-dir C:\repos\Local-Forge-main\engine --host 127.0.0.1 --port 8000
```

### 3) 에셋 생성·검증·설치

```powershell
npm run forge
```

각 콘셉트를 엔진에 업로드해 GLB를 생성하고, SHA-256을 응답 헤더·provenance manifest와
대조한 뒤 `public/assets/models/generated/`에 저장합니다.

### 자동 채택 규칙

`src/core/assets.js`는 부팅 시 `generated/manifest.json`을 읽습니다.

- `source: "trellis2"` (실제 AI 생성) → 해당 함종은 GLB 모델 사용 (스펙 길이로 자동 스케일·정렬)
- `source: "mock"` (테스트 메시) → 무시하고 프로시저럴 모델 유지

**이 PC(RTX 3070 8GB)에서는 TRELLIS.2-4B(32GB VRAM 필요)를 실행할 수 없어 mock으로
파이프라인만 검증되어 있습니다.** RTX 5090 PC에서 `docs/RTX5090-TRELLIS2.md`(Local-Forge 저장소)
절차로 trellis2 백엔드를 띄운 뒤 위 2)~3)만 다시 실행하면 게임이 자동으로 AI 생성 모델을 사용합니다.

## 비주얼 (3D 고도화 3라운드 반영)

- **함선 5종** 절차 모델(판옥선·거북선·세키부네·아타케부네·고바야, 각 ≤45k 정점/≤22 드로우콜): 절차 생성 널판·천·철·회벽 텍스처(노멀맵 포함), 진짜 포문·덮개, 자세가 다른 병사, 삭구/줄사다리, 등롱, 용머리·철갑·성곽 조형. 돛 부풀기·깃발 진행파·노 젓기 애니메이션, 피해에 따른 돛 찢김·포탄 구멍·낙범.
- **바다** Gerstner 파도(CPU 부력과 동일 파형) + 반해상도 평면 반사 + 해안·선체 접촉 거품 + 태양 글리터/SSS. `ocean.reflection = { enabled, scale, every }`로 성능 조절.
- **지형/하늘** fbm 섬(다중 봉우리·절벽·모래 해안)+소나무·바위 인스턴싱+원경 산, 대기 산란 하늘 + 적운/빌보드 구름 + 별/달, 폭풍 비·번개.
- **포스트프로세싱** MSAA 컴포저 → 갓레이 → 블룸 → 프리셋별 컬러 그레이딩 → GTAO → 출력.
- **이펙트** 라이팅된 연기(침식 노이즈), 포구 화염 라이트, 물기둥, 나무 파편, 화재, 리본 항적(GPU 파형 정합), 침몰 소용돌이·기포·부유 잔해. 종전 시 시네마틱 카메라.

## 개발 도구 — 함선 뷰어와 헤드리스 스크린샷

3D 작업을 눈으로 검증하기 위한 도구입니다(개발 서버가 떠 있어야 함).

```bash
node tools/shot.mjs viewer geobukseon --views=quarter,side,front,detail --out=shots/test
```

- `viewer <shipType|all>` — `?viewer=` 뷰어 모드로 함선을 여러 각도에서 캡처(`--bg=studio`, `--preset=sunset`).
- `game --mission=okpo --sim=600 --extra` — 전투에 진입해 N프레임 진행 후 캡처(`--extra`는 일제사격 장면 추가). 헤드리스 FPS도 출력.
- `title` — 타이틀 화면 캡처.
- 브라우저에서 직접 보려면 `http://localhost:5173/?viewer=panokseon&preset=sunset` (드래그 없이 자동 회전).

비주얼 규약과 예산은 [SPEC2.md](SPEC2.md)에 정리되어 있습니다.

## 프로젝트 구조

```
src/
  main.js            부팅·상태 머신(타이틀→프롤로그→해전 선택→브리핑→전투→엔딩)·렌더 루프
  battle/battle.js   전투 오케스트레이터(웨이브·목표·특수 메커니즘·카메라·섬 충돌)
  core/              이벤트 버스, 입력, 에셋 로더(GLB↔프로시저럴), 저장
  ships/             함선 스펙·프로시저럴 모델 팩토리, 함선 엔티티(부력·조타·침몰)
  world/             Gerstner 파도 셰이더 바다(부력과 동일 파형), 하늘·조명·안개 프리셋, 섬
  combat/            포격·탄도·OBB 명중·충돌·램, 파티클 이펙트, 적 AI(등선육박·포격·기함·도주)
  story/             4대 해전 시나리오·대사 데이터, 대화 UI(타자기·초상)
  ui/                HUD(체력·재장전·미니맵), 메뉴(타이틀·브리핑·승전·엔딩), 테마 CSS
  audio/             프로시저럴 WebAudio(포성·파도·국악풍 트랙 7종)
tools/
  make_concepts.py   PIL 함선 콘셉트 이미지 생성
  forge_assets.mjs   LocalForge API 클라이언트(업로드→폴링→GLB 다운로드→무결성 검증)
```
