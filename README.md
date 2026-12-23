# ⛳ 골프 코스 시뮬레이터 (Course Golf 3D)

> **Google AI Studio · Gemini API + Three.js**로 만든 무료 골프 코스 시뮬레이터
> 가상의 해안 골프장 **‘해무곶 링크스’**에서 **2D 지도로 샷을 계획**하고 **3D로 공 궤적**을 확인하세요. Gemini **AI 캐디**가 바람·라이·해저드를 읽어 클럽과 조준을 추천하고, **코스 디자이너**로서 새 홀을 설계합니다.

**🔗 바로 플레이:** https://djai32521.github.io/Course_Golf_3D/
**🧪 데모 모드(API 키 없이 모든 기능):** https://djai32521.github.io/Course_Golf_3D/?demo

![골프 코스 시뮬레이터 게임 화면](docs/tee_ko.png)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 🌊 해안 코스 3홀 | 1번 등대 도그레그(파4) · 2번 해무 절벽 파3(만 넘기기) · 3번 갈매기 롱 파5 — 모두 가상의 홀 |
| 🗺️ 2D 샷 플래너 | 지도를 눌러 목표 지정 → 클럽·힘 자동 계산, 분산 타원과 **바람을 반영한 예상 낙하 지점** 표시 |
| 🎥 3D 샷 | Three.js 지형(높이맵·페어웨이 줄무늬·벙커·바다 절벽·등대·나무), 공 궤적 트레일, 추적 카메라, 위에서 보기 |
| 🏌️ 타이밍 스윙 | Space(또는 스윙 버튼) 두 번 — 바늘이 가운데면 똑바로, 빗나가면 훅/슬라이스 |
| ⚙️ 물리 | 공기 저항·양력·바람(상대 속도)·사이드 스핀, 라이별 바운스·런(러프·벙커·그린), 그린 경사 퍼팅 |
| 🧢 AI 캐디 | 거리·바람(맞바람/측풍)·라인 위 지면·바다까지 거리·벙커 위치를 보고 클럽/힘/조준 보정을 **구조화 출력(JSON)**으로 추천 → “추천대로 세팅” |
| ✨ AI 코스 디자이너 | 콘셉트를 적으면 Gemini가 파·길이·도그레그·바다 방향·벙커·그린 경사를 JSON으로 설계 → 라운드에 홀 추가 |
| 📝 홀 리뷰 | 홀 아웃 후 샷 기록을 Gemini 캐디가 하나씩 리뷰 |
| 🌊 벌타 규칙 | 바다 1벌타(해안선 드롭), OB 1벌타 + 원위치 |
| 📱 모바일 · 🌐 한/영 | 터치 버튼·작은 지도, `?lang=en` |

## 사용 방법

1. 키 없이도 **⛳ 라운드 시작**으로 기본 3홀을 플레이할 수 있습니다.
2. AI 기능을 쓰려면 [Google AI Studio](https://aistudio.google.com/apikey)에서 **Get API key → Create API key**로 무료 키를 발급합니다.
3. 오른쪽 위 **API 키** 버튼에 붙여넣고 모델을 고릅니다. (기본 `gemini-4-neon` · 최고 성능 `gemini-4-carbon` · 가벼운 `gemini-helium` · 직접 입력)
4. 조작: `←` `→` 조준, `↑` `↓` 클럽, `Q` `E` 힘, `Space` 두 번 스윙, `V` 위에서 보기, `C` 캐디. 오른쪽 2D 지도를 누르면 목표 지점이 정해집니다.

## 핵심 코드 — AI 캐디 구조화 출력

```js
const CADDIE_SCHEMA = {
  type: "OBJECT",
  properties: {
    club:       { type: "STRING", enum: ["D", "W3", "I5", "I7", "I9", "PW", "SW", "PT"] },
    powerPct:   { type: "INTEGER" },   // 10~100
    aimOffsetM: { type: "NUMBER" },    // 핀 방향 기준 좌(-)/우(+) 보정
    shape:      { type: "STRING", enum: ["straight", "draw", "fade"] },
    advice:     { type: "STRING" },
    risk:       { type: "STRING" }
  },
  required: ["club", "powerPct", "aimOffsetM", "shape", "advice", "risk"]
};
const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
  body: JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt + JSON.stringify(situation()) }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: CADDIE_SCHEMA }
  })
});
```

`situation()`에는 핀까지 거리, 라이, 맞바람/측풍 성분(m/s), 공→핀 라인 20m 간격 지면 종류, 바다까지 거리, 벙커 상대 위치, 라이를 반영한 클럽별 캐리가 들어갑니다.

## 로컬 실행

```bash
git clone https://github.com/djai32521/Course_Golf_3D.git
cd Course_Golf_3D
npx serve .        # 또는 python -m http.server 8080
```

## 파일 구조

```
index.html   화면 구조 + SEO 메타태그 + JSON-LD + three.js importmap
app.js       홀 생성(표면·높이 함수), Three.js 지형, 공 비행·런 물리, 2D 플래너, AI 캐디·코스 디자이너·리뷰, 효과음
i18n.js      한국어/영어 문구 + 데모 캐디 조언
styles.css   스타일 (반응형, 모바일)
```

## 시리즈: AI Studio 게임 31선

10번째 게임입니다. 전체 목록은 블로그와 [GitHub 프로필](https://github.com/djai32521)에서 확인하세요.

## 라이선스

MIT

---

### English

**Course Golf 3D** — a free golf course simulator built with Google AI Studio (Gemini API) and Three.js. Play three fictional seaside holes at “Seafog Cape Links”: plan each shot on a 2D map (dispersion ellipse and a wind-aware predicted landing spot), then watch it fly in 3D. Timing-based swing, drag/lift/wind/side-spin ball physics, lie-dependent bounce and roll, sloped greens, sea and OB penalties. Gemini acts as your caddie (club/power/aim offset via structured JSON), designs new holes from a concept, and reviews each hole. Playable without an API key (`?demo` shows every AI feature). Default model `gemini-4-neon`. Korean by default, English via the toggle.
