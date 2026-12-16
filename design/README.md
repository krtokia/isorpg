# 잔불의 변방 기획과 게임 데이터

기획 원문은 기획 담당이 [기획/](기획/)에 보관합니다. 기획·개발이 함께 편집하는 [data/](data/)의 CSV가 서버와 브라우저 양쪽의 게임 수치 원본입니다. 두 폴더 모두 공개 저장소에 둘 수 있습니다. 개발 담당은 생성기·공식 구현·시험을 관리합니다.

[게임 현황](현황.md)은 프로젝트 루트에서 `npm run status`로 재생성합니다. `npm run data`도 함께 갱신하므로 CSV와 현황 문서를 같은 커밋에 담으세요.

## 표를 고치고 게임에서 확인하기

1. 기존 행의 값을 고칩니다. 예를 들어 고급 물약의 회복량은 `items.csv`에서 `fineTonic` 행의 `heal`, 상점 가격은 `shop.csv`에서 같은 아이템의 `buy`입니다. 열 추가나 의미 변경은 기획·개발이 먼저 합의합니다.
2. 프로젝트 루트에서 Node 22.12 이상으로 아래 명령을 실행합니다. 처음 받았으면 먼저 `npm ci`를 실행합니다. CSV를 수정했다면 위 방법으로 현황을 재생성해 커밋한 뒤 시험합니다.

   ```sh
   npm run check:data
   npm test
   npm run build
   ```

3. `npm run dev`로 게임을 열어 변경한 항목을 확인합니다. 이미 개발 서버가 실행 중이면 별도 터미널에서 `npm run data`를 실행합니다. 개발 서버가 생성된 TS 변경을 감지합니다.
4. [CHANGELOG.md](CHANGELOG.md)에 날짜·무엇·왜·이슈 번호를 기록합니다. 개발에 넘길 때 이슈 **#N**에 CSV 파일·행 ID·전후 값·의도·확인 결과를 적고 해당 이슈를 커밋에 연결합니다. 예를 들어 “#N 고급 물약, heal 60 → 65, 회복량 조정”처럼 적습니다.
5. 13.5판은 13판 커밋 `752a6de`에서 저장한 게임 표와 전환 후 출력을 대조합니다. 앞으로 의도한 균형 변경으로 동일성 시험이 실패하면 개발 담당이 이슈에 명시한 차이와 실제 차이를 대조하고 기대값을 함께 갱신합니다. 생성기는 시험 기준 파일을 덮어쓰지 않습니다.

`npm run data`는 모든 표를 검사한 뒤 [생성기](../scripts/data/generate.mjs)로 `shared/src/generated/tables.ts`를 만듭니다. 설치·dev·build 앞에서 자동 실행합니다. test도 TS를 먼저 생성하고, 현황 문서는 작업 사본과 현재 커밋이 생성 결과와 모두 일치하는지 검사합니다. 생성된 TS는 Git에서 제외합니다. 생성된 키로 아이템·몬스터·스킬 등의 TypeScript 유니온을 만들며 실행 중에는 파일을 읽지 않습니다. `check:data`는 검사만 실행합니다. 오류의 `파일.csv:줄`은 헤더를 포함한 실제 줄 번호입니다.

17판으로 갱신한 기준 JSON과 현재 게임의 덤프는 아래 명령으로 바이트 단위까지 비교할 수 있습니다. 배열과 ID 순서를 보존하고 각 레코드의 키 순서를 정규화합니다. 드랍 기준값에는 몹별 각 추첨에서 결과가 바뀌는 확률 경계도 들어 있습니다.

```sh
node --import tsx scripts/data-snapshot.ts | cmp - tests/fixtures/edition13-data.json
```

고정 시드로 전환 전후의 `npm run balance`, `npm run balance:13`, `npm run balance -- --melee`, `--growth`, `--floors` 출력을 각각 대조했습니다. 11개 사냥터의 분당 처치·경험치와 10층 × 2직업 × 20시드의 보스 승패·시간이 모두 일치했습니다. 두 버전 모두 400전 중 356승이었고, 층·직업별 승리 평균은 60.6~115.6초였습니다.

## CSV 작성 규칙

- UTF-8로 저장합니다. 엑셀의 ‘CSV UTF-8’과 BOM, LF·CRLF를 지원합니다. 첫 행은 정해진 영문 열 이름입니다. 열 순서는 바꿀 수 있습니다.
- 한 레코드에 한 항목을 둡니다. 쉼표·줄바꿈·큰따옴표를 포함한 칸은 큰따옴표로 감싸고, 칸 안의 큰따옴표는 두 번 씁니다. 빈 선택 칸은 아래 표의 기본값을 따릅니다. 값 `0`은 숫자 0입니다.
- 새 ID는 영문 소문자·숫자·밑줄을 사용합니다. 확정한 ID는 유지합니다. 13판에서 저장한 `bronzeSplinter`, `book_splitCoal` 같은 기존 키는 대소문자까지 보존합니다. 검사기는 구판 ID 목록으로 누락과 대소문자 변경을 확인합니다.
- 확률 10%는 `0.1`, 공속 1.18배는 `1.18`입니다. 시간은 ms, 거리는 맵의 칸입니다. 목록 안에서만 `|`로 값을 나눕니다. 대체품·전리품·강화 확률의 순서가 추첨에 쓰입니다.
- 상점 행 순서는 화면 순서입니다. 한 몬스터의 드랍 행 순서와 한 맵의 출현 행 순서는 고정 시드 결과에 영향을 줍니다. 장비의 `order`는 종류를 가로지르는 기존 가방·저장 처리 순서를 유지합니다.

## CSV 목록

| 파일 | 편집 대상 |
| --- | --- |
| [items.csv](data/items.csv) | 물약·재료·주문서·이동석·책의 이름, 효과, 판매 금액과 고정 설명 |
| [weapons.csv](data/weapons.csv) · [families.csv](data/families.csv) | 무기별 공격과 보너스, 계열별 기본 공속·손·표시 이름 |
| [armors.csv](data/armors.csv) · [accessories.csv](data/accessories.csv) | 방어구·방패·장신구의 강화 전 수치와 착용 보너스 |
| [enhancement.csv](data/enhancement.csv) | 안전 강화와 단계별 성공 확률 |
| [shop.csv](data/shop.csv) | 상점에서 살 수 있는 모든 물건과 가격. 책의 스킬 가격도 여기서 읽음 |
| [monsters.csv](data/monsters.csv) · [bosses.csv](data/bosses.csv) · [field_bosses.csv](data/field_bosses.csv) | 지상·동굴 일반 몹과 지상·층 보스의 능력치·패턴·보상 |
| [zones.csv](data/zones.csv) · [floors.csv](data/floors.csv) · [spawns.csv](data/spawns.csv) | 지상 4구역 권장 레벨·배율·보스, 동굴 10층 연결, 지상(96×96)·동굴(40×40) 출현 좌표 |
| [manor_sections.csv](data/manor_sections.csv) · [manor_spawns.csv](data/manor_spawns.csv) · [manor_layout.csv](data/manor_layout.csv) | 마녀의 저택 구간·무리·방·장식·계단·지상 연결로 |
| [destinations.csv](data/destinations.csv) | 축복 순간이동 주문서의 목적지 이름·분류·맵·도착 칸 |
| [blessing.csv](data/blessing.csv) | 축복 강화 성공 뒤의 증가폭 분포 |
| [hideout_sections.csv](data/hideout_sections.csv) · [hideout_spawns.csv](data/hideout_spawns.csv) | 강도 소굴 구간 경계·권장 레벨·색·인식 거리, 보초·무리·두목 출현 위치 |
| [drops.csv](data/drops.csv) · [drop_extensions.csv](data/drop_extensions.csv) | 몹별 독립 추첨과 해당 층에서 추가되는 대체 장비 |
| [jobs.csv](data/jobs.csv) | 직업별 기본 스탯·성장·시작 장비 |
| [skills.csv](data/skills.csv) · [morphs.csv](data/morphs.csv) · [buffs.csv](data/buffs.csv) | 스킬 비용·효과, 변신별 전투 값, 가속 물약 단계 |
| [rules.csv](data/rules.csv) | 레벨 경험치 공식 계수, 스탯 상한·회복·명중, 강화 외 전투 확률·패턴 시간, 가방·공통 스택 한도 |

경험치는 `rules.csv`의 `xp_base`, `xp_linear`, `xp_quadratic`, `xp_knee`, `xp_factor`, `level_cap`으로 계산합니다. 예전 저장 경험치를 읽는 당시의 공식은 저장 호환 코드에 고정합니다. 장비는 한 사본씩, 나머지 물건은 공통 `stack_limit`까지 쌓입니다. 기본 가방 한도는 `bag_slots`입니다.

저택의 직사각형 배치는 manor_layout.csv에서 읽습니다. 기존 맵 지형·벽·계단 좌표와 이동 경로, 공격 판정 순서·반올림·난수 소비 순서, 보스 행동·스킬 실행, 저장 이전, UI·렌더링·직접 조작은 코드에 둡니다. 설명 중 장착 비교, 레벨·지속 시간처럼 현재 수치에 의존하는 문구는 표를 읽어 화면에서 조합합니다. 아이콘·몬스터 외형·스킬 효과에 새 동작이 필요한 경우 개발에서 구현합니다.

## 열 사전

아래 표에서 **ID**는 한 항목의 고정 키, **참조**는 지정한 표에 존재하는 키입니다. **정수≥0**은 0을 포함하는 안전한 정수, **양의 정수**는 1 이상, **양수**는 0보다 큰 유한 수, **확률**은 0~1입니다. 선택 열은 비워 둘 수 있습니다.

### 아이템과 장비

| 표 | 열 | 뜻·단위 | 허용값·빈 칸 |
| --- | --- | --- | --- |
| 항목 표 공통 | `id`, `name` | 고정 ID, 표시 이름 | 고유 ID, 비어 있지 않은 문자열 |
| 아이템·장비 | `icon`, `sell` | 클라이언트 그림 키, 상인에게 팔 때 받는 금화 | 기존 그림 키, 정수≥0 |
| items | `kind` | 사용 방식 | mana, heal, speed, experience, food, passive, material, morph, return, enhance, waystone, book |
| items | `heal`, `restore` | HP, MP 회복량 | 정수≥0. 각각 heal, mana에서 필수 |
| items | `buff`, `job` | 속도·경험치·음식 버프, 사용 직업 | speed는 buffs 참조, experience는 experience, food는 food_hp. job은 jobs 참조 또는 빈 칸 |
| items | `slot`, `destination`, `skill` | 강화 대상, 이동석 도착 맵, 책으로 배우는 스킬 | 해당 종류에서만 필수. weapon/armor, 층 맵 참조, skills 참조. 책 ID는 book_ 뒤에 스킬 ID |
| items | `description` | 물건을 선택했을 때의 설명 | 문자열. material·return·enhance에서 필수. 다른 종류는 비우면 수치로 설명 생성 |
| 장비 공통 | `order`, `power` | 전체 장비 표시 순번, 미강화 기본 공격(무기)·방어(다른 부위) | 중복 없는 양의 정수, 정수≥0 |
| 장비 공통 | `slot` | 착용 부위 | 무기는 weapon. 방어구는 helm/armor/gloves/greaves/boots/shield. 장신구는 belt/necklace/earring/ring |
| 장비 공통 | `strength`, `agility`, `vitality`, `magic`, `mana` | 힘·민첩·체력·마력·마나 가산점 | 정수≥0, 빈 칸은 보너스 없음 |
| 장비 공통 | `maxHp`, `maxMp`, `hpRegen`, `mpRegen` | 최대 HP·MP와 자연 회복 1회당 추가 HP·MP | 정수≥0, 선택 |
| 장비 공통 | `crit`, `spellCrit`, `hitBonus` | 물리·마법 치명타율, 명중률 가산 | 확률, 선택 |
| 장비 공통 | `extraHit`, `undeadBonus` | 근접 명중당 고정 추가 타격, 언데드 피해 추가 비율 | 정수≥0, 실수≥0, 선택 |
| 장비 공통 | `mr`, `poisonResist`, `potionBonus`, `bagBonus` | 마법 피해 경감·중독 저항·HP 물약 추가 회복 비율, 추가 가방 칸 | 앞 두 열은 확률, 회복은 실수≥0, 칸은 정수≥0. 모두 선택 |
| weapons | `family`, `small`, `large` | 근접 계열과 소형·대형 대상 공격 보너스 | families 참조와 정수≥0 두 개를 함께 입력. 지팡이는 셋 모두 빈 칸 |
| families · weapons | `speed`, `pace`, `hands` | 공속 배율·표시 문구·손 개수 | 양수·문자열·1/2. 무기에서 비우면 계열 기본값. 지팡이는 한손 |
| weapons | `stun`, `safeLevel` | 명중 시 기절 추첨, 개별 안전 강화 상한 | true/false, 정수≥0. 비우면 기절 없음·부위 기본 상한 |
| armors | `block`, `reflect`, `heavy`, `job` | 기사 기준 방패 막기 확률, 막기 성공 시 피해 반사 비율, 기사 전용 중방패, 마법사 전용 장비 | 확률, 확률, true/false, weaver. 빈 칸은 보너스·제한 없음 |
| enhancement | `id`, `safe`, `bonus`, `chances` | 강화 분류, 안전 단계, +1당 수치, 안전 이후 순서별 성공률 | weapon/armor, 정수≥0, 정수≥0, 확률 목록. 마지막 확률은 이후에도 유지 |
| shop | `item`, `buy` | 물건 ID와 구매 금화 | 전체 아이템·장비 참조, 정수≥0. 무료는 0, 비매품은 행을 생략 |

### 몬스터·층·드랍

| 표 | 열 | 뜻·단위 | 허용값·빈 칸 |
| --- | --- | --- | --- |
| monsters · bosses | `race` | 종족 | slime/beast/undead/poison/caster/construct/humanoid/plant |
| monsters | `size`, `shape`, `tone` | 크기, 그림 형태 키, 색조 | small/large, 외형 키(아래 목록), field/cave/crypt |
| monsters · bosses | `hp`, `attack`, `defense` | HP, 공격, 방어. 일반 몹은 층 배율 적용 전, 보스는 해당 층 최종값 | 양의 정수, 실수≥0, 정수≥0 |
| monsters · bosses | `stepMs`, `respawnMs`, `gold` | 칸당 이동 간격, 재출현 대기(ms), 기본 금화 | 양의 정수, 양의 정수, 정수≥0 |
| monsters | `attackMs`, `sight`, `leash` | 평타 간격(ms), 인식 거리·출현점 기준 추격 한도(칸) | 양의 정수, 두 거리는 정수≥0 |
| monsters | `xp`, `goldChance`, `slowMs` | 기본 EXP, 금화 드랍 확률, 거미 둔화 지속(ms) | 정수≥0, 확률, 정수≥0. slowMs는 빈 칸이면 효과 없음 |
| monsters | `localTier`, `localDefense` | 동굴에서 현지 소형·대형 몹의 HP·공격·보상·드랍 적용 여부와 현지 방어 가산값 | true/false, 정수≥0. 비우면 기존 `defense` 가산 |
| monsters | `localAttackMs`, `localStepMs`, `localRespawnMs` | 현지형 동굴 몹의 평타 간격·칸당 이동 시간·재출현 시간 | 양의 정수(ms). 비우면 기본 열 사용 |
| monsters | `localSight`, `localLeash` | 현지형 동굴 몹의 인식 거리와 추격 한도 | 0 이상의 정수(칸). 비우면 기본 열 사용 |
| monsters | `zone`, `range`, `attackKind`, `projectile` | 지상 소속 구역, 공격 사거리(칸), 공격 판정, 원거리 투사체 키 | zones 참조, 양의 정수, melee/ranged/magic, stone/arrow/darkBolt (선택) |
| monsters | `immobile`, `packRadius`, `frontReduction` | 이동 불가(고정형), 무리 동시 어그로 반경(칸), 정면 3방향 피격 경감 비율 | true/false, 정수≥0, 확률 (선택) |
| monsters · bosses | `lootGroup` | 사용할 기본 드랍 목록의 주인 | drops.monster 참조. 같은 목록을 여러 몹이 공유 가능 |
| zones | `id`, `name`, `minLevel`, `maxLevel` | 지상 구역 ID, 구역 표시 이름, 권장 최소·최대 레벨 | 고유 ID, 문자열, 1~level_cap |
| zones | `stats`, `rewards`, `boss`, `color` | 구역 일반몹 능력치·보상 배율, 구역 보스, 미니맵 구역 색 | 양수, 양수, monsters 참조, #RRGGBB |
| field_bosses | `id`, `zone`, `pattern`, `warningMs`, `cooldownMs` | 지상 보스 ID, 구역, 고유 패턴 키, 예고 시간(ms), 재사용 대기(ms) | monsters 참조, zones 참조, plow_slam/root_heal/necro_ritual/shield_bash, 양의 정수, 정수≥0 |
| field_bosses | `rareChance`, `rareItems`, `bonusItem`, `bonusCount`, `bonusChance` | 희귀 장비 총 확률·후보 목록, 확정/보너스 소모품·수량·확률 | 확률, 장비 ID 목록(`|`), 아이템 참조, 양의 정수, 확률 (보너스 열은 선택) |
| bosses | `bonusItem`, `bonusChance` | 해당 층 보스만 독립 추첨하는 아이템 1개와 확률 | items 참조, 0~1. 두 칸을 함께 입력하거나 비움 |
| bosses | `pattern`, `trophies` | 패턴 구현 키와 전용 장비 3종 | slam/volley/summon/rage/blink, 장비 ID 세 개를 순서대로 연결 |
| floors | `depth`, `map`, `name`, `level` | 1부터 연속인 층 번호, 고정 맵 ID, 표시 이름, 권장 레벨 | 양의 정수, 고유 ID, 문자열, 1~level_cap |
| floors | `stats`, `rewards` | 몹 전투 능력치 배율, EXP·금화 배율 | 양수 |
| floors | `prefix`, `color`, `stone`, `boss` | 몹 이름 접두어, 보스 색, 이동석, 보스 | 문자열, #RRGGBB, 해당 맵행 이동석과 bosses 참조 |
| manor_sections | `id`, `name`, `minY`, `minLevel`, `maxLevel`, `sight`, `color` | garden/library/gallery의 이름·시작 y(포함)·권장 레벨·일반몹 인식 거리·구간 색 | hideout_sections와 같은 단위와 범위 |
| manor_spawns | `monster`, `x`, `y`, `pack` | 저택 몹 ID, 출현 칸, 무리 키 | 내부 1~38의 서로 다른 빈 칸, 같은 구간 임프 2~4마리가 같은 키 사용. 단독은 빈 칸 |
| manor_layout | `feature`, `x`, `y`, `endX`, `endY` | 직사각형의 양 끝 칸(포함). wall/shelf/effigy/bramble/candle/armor_stand/banner는 장애물, chamber는 마녀 방 | 저택 내부 1~38. stairsUp은 출구→저택 도착 칸, entrance는 지상 입구→기존 도로. 지상 내부 1~94. 지상 귀환은 입구에서 도로 쪽으로 한 칸 |
| blessing | `gain`, `chance` | 성공한 축복 주문서 한 장의 증가 단계·조건부 확률 | 증가폭 1·2·3 순서의 양의 정수, 각 확률 0~1·합계 1 |
| drops | `minCount`, `maxCount` | 한 더미의 최소·최대 수량(양 끝 포함) | 둘 다 빈 칸이면 1개. 양의 정수, 최소≤최대≤스택 한도. 가변 수량은 당첨 뒤 균등 추첨 |
| hideout_sections | `id`, `name`, `minY` | 구간 ID와 이름, 시작 y좌표 | store/camp/guard, 문자열, 0~39 고유 정수. 현재 y 이하에서 가장 큰 경계 사용 |
| hideout_sections | `minLevel`, `maxLevel`, `sight`, `color` | 권장 레벨 범위, 일반 강도의 출현 구간 인식 거리, 바닥·미니맵 구간 색 | 1~level_cap, 최소≤최대, 정수≥0(칸), #RRGGBB |
| hideout_spawns | `monster`, `x`, `y`, `pack` | 독립 맵 hideout의 출현 종류, 칸, 함께 반응할 무리 ID | 일반 2종·두목 참조, 내부 1~38의 서로 다른 설 수 있는 칸. pack 빈 칸은 단독, 같은 ID는 같은 구간의 2~3명. 두목은 단독 1명 |
| spawns | `map`, `monster`, `x`, `y` | 출현 맵·종류와 최종 맵 좌표(좌상단부터 칸) | field 또는 층 맵, 몹·보스 참조, 지상 0~95/동굴 0~39 정수 |
| drops | `monster`, `item`, `chance`, `alternatives` | 목록 주인, 원품, 독립 당첨 확률, 같은 추첨의 대체 장비 | 몹·보스 참조, 전체 아이템 참조, 확률, 선택 장비 ID 목록 |
| drop_extensions | `item`, `minDepth`, `maxDepth`, `alternatives` | 기존 대체 풀이 있는 원품, 시작·끝 층(포함), 덧붙일 장비 | 장비 참조, 유효 층 정수, 장비 ID 목록. 같은 원품의 구간은 겹칠 수 없음 |

외형 키는 `mossling`, `thornback`, `cinderKnight`, `caveBat`, `silkSpider`, `stoneBear`, `skeletonSoldier`, `skeletonKnight`, `poisonToad`, `darkCaster`, `scarecrow`, `tiller_machine`, `forest_wolf`, `goblin_slinger`, `treant`, `treant_root`, `zombie`, `skeleton_archer`, `necromancer`, `shield_trooper`, `spear_trooper`, `rebel_archer`, `bandit_blade`, `bandit_slinger`, `bandit_chief`, `imp`, `floating_tome`, `enchanted_armor`, `manor_witch`입니다.

소굴 일반 강도의 시야는 출현 구간의 `sight`, 두목은 `monsters.sight`를 씁니다. 두목의 확정 주머니 액수는 `monsters.gold`, 금귀걸이 기본 확률은 `drops.chance`입니다. `rules.gold_earring_bonus`는 기본 드랍 확률에 곱할 상대 증가분(0~1), `bandit_knives_cooldown`은 순간이동·칼 뿌리기 재사용(ms, 양의 정수), `bandit_knives_warning_ms`는 순간이동 뒤 칼을 던지기까지의 예고(ms, 양의 정수), `bandit_knives_radius`는 두목 둘레 반경(칸, 양수), `bandit_knives_power`는 공격 배율(양수)입니다.

저택 일반몹은 출현 구간의 인식 거리를 쓰고 마녀는 자기 방 안에서 교전합니다. `witch_decoys`는 가짜 수, `witch_min_gap`은 분신 간 최소 칸 거리입니다. `witch_interval_ms`는 분신 시작 사이 간격, `witch_warning_ms`는 제한 시간, `witch_open_ms`는 본체 발각 후 행동 중단 시간입니다. `witch_radius`와 `witch_decoy_radius`는 시간 초과와 가짜 타격 때의 폭발 반경(칸), `witch_blast_power`와 `witch_decoy_power`는 각각의 마법 공격 배율입니다.

기본 드랍은 행마다 한 번 추첨합니다. 성공한 행에 대체품이 있으면 같은 난수에서 `original_share`만큼 원품을 유지하고 나머지 구간을 대체품이 균등하게 나눕니다. 이동석·층 보스 전용품·지상 보스 소모품/희귀 장비·경험치 물약은 별도 추첨입니다. 해당 확률은 `rules.csv`와 `field_bosses.csv`에서 편집합니다. 특정 층 보스만 주는 보너스 아이템과 확률은 `bosses.csv`에서 정합니다. 층 보스가 공통으로 쓰는 평타·시야·추격 한도·경험치 기본값은 `rules.csv`의 `boss_attack_ms`, `boss_sight`, `boss_leash`, `boss_xp`를 따릅니다.

### 직업·스킬·변신·공식

| 표 | 열 | 뜻·단위 | 허용값·빈 칸 |
| --- | --- | --- | --- |
| jobs | `range`, `strength`, `agility`, `vitality`, `magic`, `mana` | 평타 사거리(칸)와 직업 기본 5능력치 | 사거리는 양의 정수, 기본 점수는 정수≥0 |
| jobs | `hpBase`, `mpBase`, `hpGrowth`, `mpGrowth` | 최대 HP·MP의 고정항과 레벨당 기본 증가량 | 고정항은 양의 정수, 증가량은 정수≥0 |
| jobs | `defenseGrowth`, `primaryFactor`, `weapon`, `armor` | 레벨당 방어, 주 능력치 공격 배율, 시작 무기·몸통 방어구 | 실수≥0, 양수, 각 부위 장비 ID |
| skills | `job`, `level`, `mp`, `cast`, `cooldown`, `range` | 습득 직업·레벨, MP 소모, 시전·재사용(ms), 사거리(칸) | jobs 참조, 1~level_cap, 나머지 정수≥0 |
| skills | `target`, `effect` | 대상 종류, 효과 구현 키 | mob/self/ground, strike/wave/stun/slow/ward/heal/haste/blink/regen/rush |
| skills | `power`, `radius`, `duration` | 피해 배율, 범위(칸), 지속(ms) | 양수, 정수≥0, 양의 정수 |
| skills | `stat`, `bonus`, `fraction`, `moveSpeed` | 버프 대상, 가산점, 최대 HP 대비 치유 비율, 가속 이동 배율 | attack/defense/strength, 정수≥0, 확률, 양수 |
| skills | `availability` | 기술의 습득 구분 | 빈 칸은 일반, rare는 희귀, retired는 저장 전용 |
| skills | `interval` | regen 회복 또는 rush 소모 주기(ms) | 양의 정수, duration을 나누어떨어지게 설정 |
| skills | `attackSpeed`, `leech`, `drain`, `hpFloor` | rush 공속 배율, 실제 가한 피해 대비 회복률, 최대 HP 대비 틱 소모율·HP 하한 | 양수, 나머지 0~1 |
| skills | `material`, `cost` | rush 시전 완료 때 차감할 재료와 개수 | items 참조, 양의 정수 |
| morphs | `level`, `moveSpeed`, `attackSpeed` | 변신 가능 레벨, 이동·평타 공속 배율 | 1~level_cap, 양수 |
| morphs | `attack`, `defense`, `magic`, `hit`, `evade` | 공격·방어·마력 가산점, 명중·회피 가산율 | 점수는 음수 포함 정수, 가산율은 확률 |
| morphs | `naturalWeapon`, `range`, `skills`, `spellPower` | 맨몸 공격, 평타 사거리(칸), 스킬 허용, 주문 배율 | 정수≥0 또는 빈 칸(착용 무기 사용), 양의 정수, true/false, 양수 |
| buffs | `step`, `attack`, `duration` | 이동·평타 공속 배율, 지속(ms) | 양수, 양수, 양의 정수 |
| destinations | `id`, `category`, `name`, `map`, `x`, `y` | 저장하지 않는 목적지 ID, 목록 분류, 화면 이름, 맵, 도착 칸 | 고유 ID, hunt/dungeon/boss, 문자열, field·hideout·manor·동굴 층 맵, 맵 안쪽 정수. 걸을 수 있고 몹이 바로 덤비지 않는지는 시험이 검사 |
| rules | `id`, `value`, `meaning` | 공식이 참조하는 키, 계수, 기획자가 읽을 뜻·단위 | 등록된 고정 키, 유한 수, 문자열. 계수별 뜻·단위는 각 행에 기재 |

스킬의 효과에 맞는 칸만 채웁니다. strike는 power, wave는 power·radius, stun/slow는 power·duration, ward는 stat·bonus·duration, heal은 fraction, haste는 moveSpeed를 씁니다. blink는 효과용 숫자 칸을 비웁니다. regen은 duration·interval·fraction을, rush는 duration·interval과 공속·피흡·소모·하한·재료 열을 씁니다.

공식 계수별 입력 범위는 다음과 같습니다. 확률 항목은 층 가산까지 적용한 결과도 1 이하여야 합니다. 소프트 상한은 둘째 값이 첫째 값 이상입니다.

| value 범위 | rules.csv의 id |
| --- | --- |
| 양의 정수 | `teleport_cooldown_ms`, `teleport_min_distance`, `tick_ms`, `player_step_ms`, `player_attack_ms`, `drop_lifetime_ms`, `potion_cooldown_ms`, `return_cast_ms`, `bag_slots`, `stack_limit`, `experience_duration`, `level_cap`, `xp_base`, `xp_knee`, `damage_spread`, `regen_ms`, `creation_cap`, `first_stat_level`, `morph_duration_ms`, `min_step_ms`, `min_attack_ms`, `combat_caster_range`, `combat_poison_duration`, `combat_poison_interval`, `combat_stun_ms`, `boss_summon_cooldown`, `boss_cooldown`, `boss_warning_ms`, `boss_attack_ms`, `food_hp_duration_ms`, `food_hp_bonus`, `revive_stone_cooldown_ms`, `plow_slam_length`, `treant_heal_interval_ms`, `treant_heal_ticks`, `necro_revive_ms`, `necro_aoe_range`, `knight_bash_stun_ms`, `witch_interval_ms`, `witch_warning_ms`, `witch_open_ms`, `witch_decoys`, `witch_min_gap` |
| 정수≥0 | `buff_warning_ms`, `xp_linear`, `xp_quadratic`, `damage_offset`, `creation_points`, `free_reset_level`, `reset_price`, `soft_first`, `soft_second`, `safe_mp`, `idle_mp`, `magic_recovery_ms`, `boss_opening_ms`, `boss_summon_limit`, `boss_slam_range`, `boss_sight`, `boss_leash`, `boss_xp`, `knight_bash_post_delay_ms` |
| 양수 | `experience_multiplier`, `xp_factor`, `soft_mid_divisor`, `soft_high_divisor`, `growth_divisor`, `resource_factor`, `slow_factor`, `haste_cap`, `hp_regen_divisor`, `mp_regen_divisor`, `magic_slow_factor`, `combat_crit_multiplier`, `boss_pattern_power`, `boss_rage_interval`, `plow_slam_power`, `necro_aoe_power`, `knight_bash_power`, `witch_radius`, `witch_decoy_radius`, `witch_blast_power`, `witch_decoy_power` |
| 확률 0~1 | `death_xp_loss`, `default_miss`, `boss_potion_base`, `boss_potion_depth`, `mob_potion_base`, `mob_potion_depth`, `boss_stone`, `last_boss_stone`, `mob_stone`, `boss_next_stone`, `mob_next_stone`, `trophy_chance`, `original_share`, `block_cap`, `mage_block_factor`, `hit_cap`, `hit_base`, `keeper_hit_strength`, `hit_agility`, `evade_cap`, `evade_base`, `evade_agility`, `combat_crit_base`, `combat_crit_per_agility`, `combat_crit_cap`, `combat_spell_crit_base`, `combat_spell_crit_per_magic`, `combat_spell_crit_cap`, `combat_mr_cap`, `combat_poison_chance`, `combat_poison_hp_fraction`, `combat_stun_chance`, `boss_rage_hp`, `boss_summon_hp`, `revive_stone_hp_fraction`, `treant_heal_trigger`, `treant_heal_fraction` |
| 실수≥0 | `attack_growth`, `haste_agility`, `heal_magic`, `combat_caster_armor_factor`, `boss_slam_radius`, `boss_radius`, `necro_aoe_radius` |
