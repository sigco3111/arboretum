# 수목원 (Arboretum)

아이폰에서 플레이하는 모바일 수목원 경영 게임 프로토타입.

**플레이:** https://sigco3111.github.io/arboretum/

## 게임 구성

- **묘목장** — 수익 엔진. 묘목에 물을 주고 일반/우수/최고급 등급으로 키워 시장이나 주문서에 판매. 완성 묘목은 판매하거나 수목원에 바로 자동 이식할 수 있으며, 이식한 나무는 어린나무부터 자랍니다.
- **수목원 현황**: 오늘 입장객과 입장료, 최근 7일 추이, 구역별 방문 지도와 필요한 수종을 확인합니다. 지도에 반투명 추천 나무를 띄운 뒤 묘목장에서 해당 수종을 키울 수 있습니다.
- **수목원** — 3개 구역(참나무 광장, 단풍 연못가, 하늘 정원)에 나무를 심고 수집하는 공간. 수종 10종 × 3단계 성장
- **방문객 경제** — 입장료, 매점, 카페, 기부함. 명성과 매력도가 손님 수를 결정
- **계절** — 봄 신록, 가을 단풍, 겨울 낙엽
- **경영** — 위임(자동 관리) 토글, 입장료 슬라이더, 구역/수종 해금, 주문서 게시판
- 배속 x0/x1/x3, 15초 자동저장(localStorage)

## 기술

- three.js + [ProcThreeTree](https://github.com/samg-coder/ProcThreeTree) (MIT) 수목 생성 엔진 (`vendor/treegen`)
- 배경 숲은 임포스터 LOD, iPhone 60fps 목표
- 에셋: Kenney Mini Characters / Coaster Kit / Nature Kit / Fantasy Town Kit, Tiny Treats Pretty Park (모두 CC0)

## 로컬 실행

```bash
npm install
npm run build   # docs/ 가 아닌 dist/ 에 빌드됨
npm run preview
```

`docs/` 는 GitHub Pages 배포용 빌드 산출물입니다.
