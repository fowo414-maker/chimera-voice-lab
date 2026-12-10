# Real-time Vocal Tract Visualization — 구현 문서

Chimera Voice Lab에 추가한 "실시간 발성기관 시각화"가 **어떤 데이터로, 어떤 원리로, 어떻게 화면까지 오는지**를
학생 눈높이에서 정리한 문서입니다. 모든 숫자는 이 프로젝트에서 실제로 측정하거나 검증한 값입니다.

---

## 1. 무엇을 만들었나

| 영역 | 내용 |
|---|---|
| 상단 | 이름, **Speech Mode / Manual Mode** 전환 |
| 왼쪽 | Speech: 텍스트 입력·재생 컨트롤·음성 설정 / Manual: 조음 컨트롤 |
| 가운데 | 머리·목 정중시상 단면도 (Canvas 2D). 혀·입술·턱·치아·경구개·연구개·비강·구강·인두·후두·성대·기관 12개 구조를 색으로 구분 |
| 오른쪽 | 현재 단어, 현재 음소(IPA), 조음 위치·방법, 유·무성, F0, 음소 내 진행률, 엔진 물리 상태 |
| 하단 | 음소 타임라인(클릭 재생, 구간 반복, 재생 속도) + 기존 파형·오실로스코프·스펙트럼·스펙트로그램 |

오버레이 토글: **Labels**(이름표), **Airflow**(공기 입자), **Pressure**(압력 색). 마우스를 올리면 구조 이름·역할·데이터 출처 툴팁이 뜹니다.

---

## 2. 원본 분석: CHIMERA는 무엇을 알려 주는가

설치된 `chimera-kit@0.1.0`의 타입 정의(`dist/*.d.ts`), 번들 코드, 원본 Rust 소스(`crates/chimera/src/anatomy/human.rs`, `geom.rs`), 원본 시각화 코드(`site/lib/chimera-visual`)를 직접 읽고, Node에서 엔진을 돌려 값을 확인했습니다 (`scripts/probe-airway.mjs`, `scripts/probe-live.mjs`).

### 2.1 Speech용: `voice.plan()` + `voice.stream(…, { airway })`

- `voice.plan(text)` → **Score**: 음소 목록(`sounds: {sound(IPA), t0, t1, stress}`), 단어(`words`), 피치 곡선(`pitch`), 전체 길이.
- `voice.stream(score, { airway })` → 오디오 조각(chunk)마다 `airway(state)`가 한 번 호출됩니다. `state`는 그 순간 성도의 **Float32Array 복사본**입니다.

```
[0] 연구개 포트 면적(cm²) [1] 인두 길이 [2] 구강 길이 [3..5] 구간 수 (인두 15 / 구강 16 / 비강 22, 남성 기준)
areas[…]      각 구간 단면적 cm²  (성문 → 입술 → 코)
pressures[…]  각 구간의 순간 압력 dyn/cm²
접미부: 기하 버전, hasFrame, 조음 변수 17개(jaw, tbX, tbY, ttX, ttY, ttCurl, …),
        신체 4개, 윤곽선 11개의 점 개수, 스칼라 14개, 윤곽선 좌표, 격자 샘플(11 floats씩)
```

확인한 사실:
- **Score의 타이밍은 샘플 단위로 정확합니다.** Score를 그대로 렌더하면 오디오 길이 = `score.duration` (예: 2.3332 s = 2.3332 s).
- 청크 512샘플 → 상태 약 **94개/초**. 모든 상태에 기하(hasFrame=1)가 들어 있습니다.
- 한 문장 안에서도 윤곽선 점 개수가 자세에 따라 달라집니다 (측정: 18가지 레이아웃). → 보간할 때 주의해야 함.
- 압력은 **게이지 압력**(대기압 = 0)입니다. 측정 결과: 무음 ≈ 0, /p/·/t/ 폐쇄 중 6000–9000 dyn/cm² (≈ 6–9 cmH₂O, 실제 사람의 구강내압 범위), /s/ 협착 뒤 ≈ 4000.
- **airway는 Worker 경유(`createWorkerVoice`)로는 받을 수 없습니다** (타입 문서에 "Not available through a worker"). → 직접 만든 Worker 안에서 `createVoice`를 실행해서 해결.
- Speech 경로에는 **성문(성대) 정보, 공기 유량, 폐압이 없습니다.**

### 2.2 Manual용: `chimera-kit/live`의 `createInstrument`

AudioWorklet 안에서 같은 물리 모델이 계속 돌아가고, `vowel()`, `shape()`, `source()`, `noteOn()`으로 조종합니다. 약 47회/초 텔레메트리:

| 필드 | 의미 | 측정 예 |
|---|---|---|
| `artic` (17) | 엔진이 실제로 잡고 있는 조음 변수 | /i/: 혀 (3.75, 7.65), /a/: 턱 1.64 |
| `pharynxAreas`, `mouthAreas` | 구간 단면적 | |
| `pressureRms` | 구간별 음압 RMS | 모음 최대 ≈ 1300–2000 dyn/cm² |
| `flow` | 구간별 체적 유량 | 모음 ≈ 100 cm³/s, 무성 ≈ 530 |
| `glottalArea` (256) | 최근 ~5 ms의 성문 면적 파형 | 유성 0.015–0.158 cm², 무성 0.23 |
| `f0`, `voicing`, `lungPressure`, `velumPortArea`, `noiseLevel/Node` | | 폐압 8 (cmH₂O) |

Manual에는 기하 윤곽선이 없고 `artic`만 옵니다 → 아래 3.3의 TS 포팅으로 해결.

**발견한 제약**: chimera-kit 0.1.0 live 엔진은 `shape({ttX, ttY}, {tipFree: true})`를 **에러 없이 무시**합니다 (값이 전혀 바뀌지 않음을 측정). `ttCurl`, 턱, 혀 몸통은 적용되고 혀끝은 이들을 따라갑니다. 그래서 Manual Mode에 혀끝 드래그 핸들을 **넣지 않았습니다** (움직여도 소리가 안 바뀌는 가짜 컨트롤이 되므로).

### 2.3 원본 렌더러 재사용 범위 (MIT, © Jameson Hodge)

`src/vendor/chimera-visual/`에 그대로 복사했습니다 (출처 커밋은 `README.md`, `THIRD_PARTY_NOTICES.md` 참고).

| 재사용 | 하지 않은 것과 이유 |
|---|---|
| `buildProfile`: 엔진 프레임에서 머리, 경구개, 후두 연골, 기관, 비강, 턱뼈, 성대 모양을 만드는 원본 로직 | `AnatomyRenderer.draw`: 단일 파란색 팔레트라 "구조별 색 구분" 요구와 맞지 않고, 원본 앱의 `nodeS/branchS`가 필요한데 kit의 `model.ts`에는 없음 |
| `faceHandles`: 드래그 핸들 위치 | |
| 드래그 → 조음 변수 매핑 공식 (원본 `view.ts`) | |
| `heat`, `pressureLevel`, `chaikin`, `VoiceModel` | |

---

## 3. 데이터 흐름: 엔진에서 화면까지

### 3.1 Speech Mode

```
[메인 스레드]  Speak 클릭
     │ postMessage {text, body, rate, mood}
     ▼
[chimera.worker.ts — Web Worker]
   voice.plan(text)  ──────────────► Score (IPA 음소, t0/t1, 단어, 피치)  ─┐
   voice.stream(score, {chunkSize: 512, airway})                          │
     ├─ 오디오 청크 512샘플                                               │
     └─ airway(state) : 그 청크 끝 시점의 성도 상태 복사본                 │
   16청크씩 묶어 Transferable로 전송 (복사 없이 소유권 이전)                │
     ▼                                                                   │
[ChimeraEngine]  오디오 이어 붙이기, TelemetryTrack에 상태 + 시각 저장 ◄──┘
   finish(): 각 프레임에 ±20 ms 창으로 구간별 "평균 압력"과 "음향 RMS" 계산
     ▼
[AudioPlayer]  AudioBufferSourceNode → AnalyserNode → 스피커
     │  heardPosition = 재생 위치 − (baseLatency + outputLatency) × 재생속도
     ▼
[매 화면 프레임, requestAnimationFrame]
 useChimera.frame(now)
   └─ PlaybackSynchronizer.snapshot(t)
        TelemetryTrack.locate(t) → 앞뒤 상태 i, j와 비율 α (이진 탐색)
        interpolateInto(재사용 버퍼, i, j, α)  ← 레이아웃이 같을 때만 값 단위 보간
        decodeAirway → 기하 + 면적 + 압력
        Score에서 현재 음소 → 유·무성, 계획된 F0
        estimateFlow(면적, 연구개 포트, 성문면적 추정, 폐압 추정) → 유량
   └─ VocalTractRenderer.draw(ctx, snapshot)   ← React 렌더 없음
   └─ 100 ms마다(또는 음소가 바뀔 때) readout 스토어 갱신 → Inspector만 다시 렌더
```

**동기화의 핵심 아이디어: 시계는 하나뿐입니다.** 시각화는 자기 타이머를 갖지 않고 매 프레임 `player.heardPosition`을 물어봅니다. 그래서 일시정지, 정지, 다시 재생, 탐색(seek), 재생 속도, 구간 반복이 전부 플레이어 쪽에서만 처리되고, 그림은 자동으로 따라옵니다.

- **왜 지연(latency) 보정?** `context.currentTime`은 오디오 스레드가 *처리 중인* 시각이고, 스피커에서 *들리는* 시각은 출력 버퍼만큼 늦습니다. 그 차이(`baseLatency + outputLatency`, 보통 10–40 ms)를 빼서 소리와 그림을 맞춥니다.
- **왜 보간?** 상태는 94개/초인데 화면은 60–240 fps입니다. 이웃 상태 둘을 섞으면 움직임이 매끄럽습니다. 단, 윤곽선 점 개수가 다르면 점끼리 대응이 안 되므로 **더 가까운 상태를 그대로** 씁니다 (측정: 218쌍 중 195쌍이 보간 가능).
- **음소 클릭 → 그 지점부터 재생**: `player.play(t0)` 하나로 오디오와 애니메이션이 같이 이동합니다.
- **구간 반복**: `AudioBufferSourceNode`의 `loop/loopStart/loopEnd`(오디오 스레드에서 샘플 단위 반복)를 쓰고, 위치 계산식도 같은 규칙으로 감아서(wrap) 그림이 함께 반복됩니다.

### 3.2 Manual Mode (엔진도, 상태도 Speech와 분리)

```
슬라이더 / 모음 버튼 / 캔버스 드래그 / Start voice
     ▼  instrument.shape({jaw: …}) · vowel("i") · source({tension}) · noteOn/bend
[AudioWorklet: chimera-kit/live]  같은 AudioContext, 같은 AnalyserNode로 출력
     ▼  telemetry() ≈ 47회/초 (artic, areas, pressureRms, flow, glottalArea, f0 …)
[ManualVoice.snapshot()]
     artic → HumanVocalTract.compute() (엔진 기하의 TS 포팅) → 윤곽선·격자
     flow  → 그대로 사용, 비강 유량 = 인두 마지막 구간 − 구강 첫 구간 (분기점 질량보존)
     ▼
VocalTractRenderer.draw  (Speech와 같은 렌더러)
```

| | Speech Mode | Manual Mode |
|---|---|---|
| 엔진 | 직접 만든 Worker 속 `createVoice` (utterance) | `createInstrument` (AudioWorklet) |
| 입력 | 텍스트 → Score | 조음 목표값 + 유지되는 음 |
| 시간 | 오디오 플레이어의 재생 위치 | 실제 시간 |
| 상태 | 녹화된 타임라인(TelemetryTrack) | 최신 텔레메트리 한 장 |
| 수명 | 앱 시작 시 로드 | Manual 진입 시 생성, 나가면 `free()` |

모드 전환 시 Speech 재생을 멈추고, 두 엔진이 동시에 소리 나지 않게 합니다.

### 3.3 기하 포팅과 그 검증

live 엔진은 윤곽선을 주지 않으므로, 엔진의 Rust 기하 함수(`HumanVocalTract::compute`, 턱 회전 → 연구개 → 외벽 → 입술 → 혀(원호+혀끝 베지어) → 내벽 → 인두 수평선 12개 + 구강 부채꼴 31개 + 앞쪽 수직선 6개 → 접촉 모델 → 면적)를 **줄 단위로 TS로 옮겼습니다** (`src/engine/anatomy/humanTract.ts`).

검증 방법이 깔끔합니다: Speech의 airway 상태에는 **엔진이 쓴 조음 변수와 엔진이 계산한 윤곽선이 함께** 들어 있습니다. 그러니 그 조음 변수를 포팅 코드에 넣고 결과를 엔진 결과와 비교하면 됩니다.

```
npm run verify:geometry
male    252 frames  max |port − engine| = 1.08e-5
female  252 frames  max |port − engine| = 1.31e-5
child   252 frames  max |port − engine| = 2.48e-5
PASS: 756 frames  (엔진은 float32로 저장하므로 1e-5는 반올림 오차)
```

---

## 4. 실제 데이터 · 추정 · 교육용 표현 구분 (중요)

| 화면 요소 | Speech Mode | Manual Mode |
|---|---|---|
| 혀·입술·턱·치아·연구개·후두개·기도 모양 | **엔진 실제 기하** | **엔진 실제 조음 변수** → 검증된 포팅 기하 |
| 머리·두개골·척추·기관·후두 연골·비강 외형 | 원본 CHIMERA 프로필 도안 (음향 모델 밖, 그림용) | 동일 |
| 구간 단면적, 연구개 포트, 최소 협착 표시 | **엔진** | **엔진** |
| Pressure 색 | **엔진 압력**의 ±20 ms(약 40 ms 창) 평균(공기역학적 압력, 폐쇄 뒤에 쌓임) | **엔진 음압 RMS** |
| Airflow 입자 속도 v = U/A | U: **추정**(아래), A: 엔진 | U: **엔진 유량**, A: 엔진 |
| 비강 공기 | 추정 U × 포트 면적 비 | 엔진 유량의 분기점 질량보존 |
| 성대 진동 | **개략도(schematic)**: 유·무성은 음소에서, 진동 세기는 성문 바로 위 엔진 음압에서 | **엔진 성문 면적 파형**을 느리게 재생 |
| F0 | Score의 계획 피치 (엔진이 그 값으로 렌더) | 엔진 F0 |

### Speech Mode 유량 추정식 (`src/engine/anatomy/airflowModel.ts`)

음성 공기역학의 표준 모델: 직렬로 이어진 오리피스(좁은 구멍)마다 베르누이 법칙.

```
P_lung = ½ρU² · (1/A_glottis² + 1/A_pharynx,min² + 1/(A_mouth,min + A_velumPort)²)
U = √(2·P_lung/ρ) / √(Σ 1/Aᵢ²)          ρ = 1.14×10⁻³ g/cm³
```

- 엔진 데이터: 모든 단면적, 연구개 포트 면적, 폐쇄 뒤 압력
- 추정: `P_lung` = 이 문장에서 엔진이 폐쇄 뒤에 쌓은 최대 압력(닫힌 성도는 폐와 압력이 같아진다는 추론, 3000 dyn/cm² 초과일 때만); 폐쇄가 없으면 live 엔진의 값 8 cmH₂O. 성문 면적 = live 엔진에서 잰 값(유성 평균 0.07, 무성 0.23 cm²).
- 엔진 상태로 검증(`npm run verify:telemetry`): /p/ 폐쇄 0, /s/ ≈ 450, 모음 ≈ 250 cm³/s, /m/은 전부 코로 → 사람 음성의 일반적 범위.

### 실제와 교육용 시각화의 차이 (화면에도 표시)

1. **성대는 실제로 85–400 Hz로 진동**합니다. 60 fps 화면은 이걸 보여줄 수 없습니다(초당 화면 갱신보다 진동이 몇 배 빠름 → 깜빡임/착시). 그래서 **2.5 Hz로 늦춰서** 그리고, 인셋에 "drawn 88× slower"처럼 배율을 적습니다. 측면 단면에서는 성대 개폐가 거의 안 보이므로 **위에서 본 성문(top view) 인셋**을 따로 그립니다.
2. **공기 속도는 1–40 m/s**라 눈으로 따라갈 수 없어서, 원본 CHIMERA의 지각 매핑 `2.2·ln(1+|v|/30)` cm/s로 압축합니다. 방향과 상대적인 빠르기(협착에서 빨라지고, 폐쇄 뒤에서 멈춤)는 유지됩니다.
3. 단면도는 2D 정중시상면입니다. 실제 성도는 3D이고, 엔진은 각 위치의 **면적**만 씁니다 (그림의 폭 ≠ 면적; 폭→면적 변환은 엔진의 면적 법칙).
4. 재생 속도(¼×, ½×)는 테이프 방식이라 음높이도 같이 내려갑니다. 진짜 느린 발화는 왼쪽 Voice 설정의 Speaking rate(재합성)입니다.

---

## 5. 기술 선택과 이유

| 선택 | 이유 |
|---|---|
| **Canvas 2D** (SVG 아님, Three.js 아님) | 원본 렌더러가 Canvas 2D. 매 프레임 수백 개 점의 윤곽선 + 수백 개 입자를 다시 그려야 하는데, SVG는 DOM 노드 갱신 비용이 큼. 2D 정중시상면이라 3D는 불필요 |
| **Path2D + `isPointInPath`** 로 툴팁 | 그릴 때 만든 경로를 그대로 hit-test에 재사용 → 모양이 바뀌어도 툴팁 영역이 정확 |
| **직접 만든 Worker** | `createWorkerVoice`는 airway 콜백을 못 넘김. 공개 API `createVoice`를 Worker 안에서 실행 |
| **Transferable 전송** | 오디오·상태 버퍼를 복사하지 않고 소유권만 넘김 (메모리, 시간 절약) |
| **Score를 렌더** (텍스트 대신) | 음소 타이밍이 샘플 단위로 정확해짐. 참고: 감정 스타일이 있는 입력은 원래도 Score 경로. Neutral은 엔진 내부 텍스트 경로와 미세하게 다른 소리가 나지만(둘 다 실제 엔진 출력), 정확한 동기화를 위해 Score 경로로 통일 |
| **외부 스토어 + 100 ms 스로틀** | 60 fps 루프에서 React 전체를 다시 그리지 않음. Inspector만 초당 ~10회 렌더 |
| **타임라인 DOM 직접 조작** | 재생 헤드 위치와 현재 음소 하이라이트는 `style.transform`/`classList`로 갱신 (React 렌더 없음). 음소 버튼은 DOM이라 키보드/스크린리더 접근 가능 |
| **버퍼 재사용** | 보간 버퍼, 압력·유량 배열, 입자 풀(Float32Array)을 재사용해 프레임당 할당 최소화 |
| **AudioWorklet 공유 컨텍스트** | Manual 소리도 같은 AnalyserNode를 지나므로 기존 오실로스코프·스펙트럼이 그대로 동작 |

---

## 6. 검증

| 항목 | 방법 | 결과 |
|---|---|---|
| 기하 포팅 | `npm run verify:geometry` (756 프레임, 3개 신체) | 최대 오차 2.5×10⁻⁵ |
| Speech 데이터 경로 | `npm run verify:telemetry` | 길이 일치, 전 프레임 디코드, 보간 정확, 유량 범위 |
| 기존 기능 | 기존 브라우저 E2E 33개 | 모두 통과 |
| 시각화 | 새 브라우저 E2E 20개 (실제 Chrome) | 모두 통과 |
| 빌드 | `npm run build` | 성공 |

새 E2E가 확인하는 것 (발췌):
- /m/를 클릭해 ¼속도로 재생 중 일시정지 → Inspector가 `/m/`, 협착 "closed · teeth / lips", 연구개 포트 0.36 cm² (코로 열림)
- /p/ → closed, 포트 0.00 / /ɑ/ → 열림 (1.29 cm², 인두)
- 재생 중 타임라인 하이라이트 = Inspector 음소 (6/6)
- 일시정지 중 캔버스가 변하지 않음, 구간 반복 중 시간이 선택한 단어 안에 머묾
- Manual: /i/ 혀 높고 앞, /u/ 뒤, /a/ 턱 열림; F0 220 Hz; 입술 핸들 드래그 → 엔진 입술 개구 0.19 → 1.58
- 툴팁 12개 중 11개 구조 식별 (치아는 작아서 격자 스윕에 안 걸렸을 뿐 hit 경로는 있음), 모바일 가로 넘침 없음

---

## 7. 한계와 대안

| 한계 | 대안/현재 처리 |
|---|---|
| Speech의 airway에 성문·유량·폐압 없음 | 성대는 개략도로 표시, 유량은 추정식 — 화면과 Inspector에 "schematic"/"estimate" 표기 |
| live 엔진이 혀끝 위치 목표(ttX/ttY)를 무시 | 혀끝 핸들 제외, 컬(ttCurl)만 제공, UI에 이유 표기 |
| 성대 진동은 실시간 표시 불가 | 느린 재생 + 배율 표기 + top-view 인셋, Manual은 실제 파형도 표시 |
| 머리·연골·기관은 음향 모델 밖 | 원본 CHIMERA 도안 사용, 툴팁에 출처 표기 |
| 재생 속도가 음높이도 바꿈 | 진짜 느린 발화는 Speaking rate로 재합성 |
| 영어만 발음 | chimera-kit의 사전(CMUdict) 한계 (기존 문서 참고) |

---

## 8. 파일 지도

```
src/engine/chimera.worker.ts            Speech 엔진 Worker (plan + stream + airway)
src/engine/chimeraEngine.ts             Worker 래퍼 (init / synthesize / dispose / 취소)
src/engine/audioPlayer.ts               재생, 속도, 구간 반복, heardPosition
src/engine/telemetry/telemetryDecoder.ts airway 상태 해석, 레이아웃 비교, 보간
src/engine/telemetry/telemetryTrack.ts   상태 + 시각, 평균/RMS 압력
src/engine/sync/playbackSynchronizer.ts  오디오 시각 → 스냅샷, 현재 음소/단어/F0
src/engine/anatomy/humanTract.ts         엔진 기하의 TS 포팅 (MIT)
src/engine/anatomy/airflowModel.ts       Speech 유량 추정
src/engine/anatomy/phonetics.ts          IPA 조음 정보 표
src/engine/anatomy/tractSnapshot.ts      두 모드 공통 스냅샷 형식
src/engine/manual/manualVoice.ts         live 악기 래퍼 (Manual)
src/visual/vocalTractRenderer.ts         단면도 렌더러 (VocalTractVisualizer의 그리기 부분)
src/visual/airflowVisualizer.ts          공기 입자
src/visual/organs.ts                     구조별 색·이름·역할·출처
src/hooks/useChimera.ts                  모드 분리, 프레임 샘플러, readout 스토어
src/components/tract/*                   VocalTractVisualizer, PhonemeTimeline, AnatomyInspector, ArticulationControls
src/vendor/chimera-visual/               원본 CHIMERA 렌더러 (MIT, 변경 없음)
scripts/verify-geometry.mjs, verify-telemetry.mjs, probe-airway.mjs, probe-live.mjs
```
