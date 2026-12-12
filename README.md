# 잔불의 변방

솔등 마을과 그늘숲을 오가는 브라우저용 쿼터뷰 RPG PoC입니다. 한 사람이 접속해도 플레이할 수 있고, 여러 사람이 같은 월드에서 사냥하고 채팅할 수 있습니다. 배경, 캐릭터, 아이템은 코드로 그립니다.

## 실행

mise에서 Node LTS를 활성화한 뒤 저장소 루트에서 실행합니다.

```bash
mise exec node@lts -- npm ci
npm run build
npm start
```

브라우저에서 `http://localhost:8790`을 엽니다. 서버는 `0.0.0.0`에 바인딩하고 HTTP와 WebSocket을 같은 포트에서 받습니다. 다른 기기는 서버 주소에 같은 포트로 접속합니다. 개발할 때는 `npm run dev`로 같은 주소에서 Vite 핫 리로드를 사용합니다.

| 환경변수 | 기본값 | 용도 |
| --- | --- | --- |
| `PORT` | `8790` | HTTP 및 WebSocket 포트 |
| `DATA_DIR` | `./data` | 서버의 이름별 JSON 저장 폴더. 상대 경로는 실행 디렉터리 기준 |

한글·영문·숫자 2~12자로 여행자 이름을 입력합니다. 땅을 클릭하거나 탭해 이동하고, 몬스터를 선택해 근접 공격을 반복합니다. 바닥의 금화나 아이템을 선택하면 가까이 걸어가 줍습니다. `I` 또는 가방 버튼으로 무기를 장착·해제하고, `Q` 또는 화면 아래 약수 버튼으로 회복합니다. 사망하면 현재 레벨 내 경험치 일부를 잃고 솔등 마을에서 부활합니다.

## 구조

| 경로 | 역할 |
| --- | --- |
| [shared/src/map.ts](shared/src/map.ts) | 고정 시드 64×64 맵, 지형·안전지대·건물 좌표와 이동 가능 판정 |
| [shared/src/path.ts](shared/src/path.ts) | 8방향 A*와 모서리 충돌 판정 |
| [shared/src/content.ts](shared/src/content.ts) | 몬스터 수치 및 출현 좌표, 아이템 효과, 피해·경험치·드랍 계산 |
| [shared/src/protocol.ts](shared/src/protocol.ts) | 공용 메시지 타입과 제한 |
| [server/src/world.ts](server/src/world.ts) | 이동 의도, 몬스터 추격·복귀, 전투·부활·드랍·가방 판정 |
| [server/src/motion.ts](server/src/motion.ts) | 칸당 이동 시간과 틱 시점의 위치 계산 |
| [server/src/server.ts](server/src/server.ts) · [progress.ts](server/src/progress.ts) | 10 Hz 틱, 세션·전송 제한·HTTP, 이름별 JSON 읽기와 원자적 교체 |
| [client/src/main.ts](client/src/main.ts) · [client/src/render/](client/src/render/) | 접속·채팅·HTML UI, Phaser 카메라·보간·도형 렌더링 |

몬스터 HP·공격·시야·이동·리스폰과 드랍 확률은 `MONSTERS`, 배치는 `MONSTER_SPAWNS`에서 고칩니다. 아이템 회복량과 무기 공격력은 같은 파일의 `ITEMS`에서 관리합니다. 길·벽·물·나무를 바꿀 때는 `map.ts`의 지형 생성 규칙과 `place` 좌표를 편집합니다.

### 스프라이트 교체

렌더링은 [client/src/render/](client/src/render/)에 모여 있습니다. [terrain.ts](client/src/render/terrain.ts)의 `drawTerrain`, `drawFeature`가 지면과 구조물을 그리고, [actors.ts](client/src/render/actors.ts)의 `drawActor`, `drawIcon`이 8방향 캐릭터와 아이콘을 그립니다. [renderer.ts](client/src/render/renderer.ts)에서 이 텍스처 생성 호출을 스프라이트 로딩과 프레임 선택으로 교체할 수 있습니다. 이미지의 발 기준점·클릭 영역을 새 크기에 맞추고, `geometry.ts`의 좌표 변환과 발 위치 기반 깊이 정렬을 사용합니다. HTML 가방과 약수 버튼은 현재 `drawIcon`을 공유합니다.

## WebSocket 프로토콜

동일 출처의 `/ws`에 연결해 JSON 텍스트를 교환합니다. 입력은 메시지당 1,024바이트, 최근 1초에 16개까지 받습니다. 상한을 넘긴 연결은 닫고, 미등록 메시지와 잘못된 의도는 무시합니다. 같은 이름으로 접속하면 기존 세션의 진행을 저장한 뒤 연결을 교체합니다. 영문 이름은 대소문자를 같은 이름으로 취급합니다.

| 방향 | `type` | 필드와 동작 |
| --- | --- | --- |
| 클라이언트 → 서버 | `join` | `name`으로 입장 |
| 클라이언트 → 서버 | `move` | `x`, `y`의 정수 목표 칸으로 이동 요청 |
| 클라이언트 → 서버 | `attack` | 몬스터 `id`를 목표로 근접 공격 요청 |
| 클라이언트 → 서버 | `pickup` | 드랍 `id`를 목표로 줍기 요청 |
| 클라이언트 → 서버 | `equip` | 보유한 무기 `item`의 장착·해제 요청 |
| 클라이언트 → 서버 | `use` | 약수 `item`의 사용 요청 |
| 양방향 | `chat` | `text` 최대 120자. 서버가 발신자 `name`을 붙여 전송 |
| 서버 → 클라이언트 | `welcome` | 현재 연결의 플레이어 `id` |
| 서버 → 클라이언트 | `state` | `tick`, `players`, `monsters`, `drops`, 개인 진행 정보 `self`, 틱 중 발생한 `events` |
| 서버 → 클라이언트 | `error` | 입장 실패 사유 `text` |

서버는 경로를 정해 플레이어를 칸당 250ms로 움직입니다. 타격과 줍기는 유효한 대상에 인접한 뒤 판정합니다. 몬스터는 안전지대를 통과하거나 공격할 수 없습니다. 한 드랍은 먼저 도달한 한 명이 얻으며 45초 뒤 사라집니다. 클라이언트는 수신한 스냅샷 사이를 보간해 위치를 표시합니다.

## 검증

```bash
npm test
PLAYWRIGHT_BROWSERS_PATH=.playwright npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH=.playwright npm run screens
npm run load
```

- `npm test`는 A*·전투·성장·드랍·몬스터 AI 단위 시험과 실제 WebSocket 통합 시험을 실행합니다. 통합 시험은 두 봇이 서로 보이는 상태에서 사냥한 뒤 다른 봇이 드랍을 줍고, 서버 재시작 뒤 진행을 이어 가는지 확인합니다.
- 화면 캡처는 빌드 후 실행합니다. [PC 마을](docs/screens/01-town-desktop.png), [PC 사냥](docs/screens/02-hunt-desktop.png), [폰 세로 가방](docs/screens/03-pack-phone.png), [폰 가로 마을](docs/screens/04-town-phone-landscape.png).
- 부하 측정은 로컬 Node 24.21.0에서 실제 WebSocket 20봇을 60초 동안 움직여 별도 서버 프로세스의 CPU와 100ms 틱 예정 시각 대비 지연을 기록합니다. 600틱, CPU 2.48% (논리 코어 1개 기준), 지연 p95 1.90ms·최대 40.87ms, 처리 시간 p95 12.53ms였습니다.

## 알려진 한계

- 이름만으로 접속하는 PoC라서 다른 사람이 같은 이름을 쓰면 해당 진행을 열 수 있습니다. PK는 없습니다.
- 마지막으로 도착한 칸과 진행을 접속 종료·서버 종료 시, 접속 중에는 5초마다 JSON으로 저장합니다. 서버가 비정상 종료되면 최근 저장 이후 진행이 유실될 수 있습니다. 몬스터와 바닥 드랍은 메모리에만 있습니다.
- 단일 월드에서 매 틱 전체 월드 상태를 전송합니다. 2~4명 플레이를 대상으로 하며 여러 서버 간 동기화는 구현 범위 밖입니다.
