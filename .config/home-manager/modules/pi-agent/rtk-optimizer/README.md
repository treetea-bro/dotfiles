# RTK Minimal + Hashline Pro 로컬 패치

대상: `pi-rtk-optimizer@0.9.0`. 확인한 Pro 버전: `pi-hashline-edit-pro@7.2.1`.
업스트림에 배포된 수정이 아니라 이 저장소의 로컬 패치다.

## 단순화한 동작

- Source filtering은 truncation 임계값과 독립적으로 실행한다.
- `abcde│content`를 Pro 행으로 인식하며, 유지하는 행의 앵커와 들여쓰기를 그대로 반환한다.
- Minimal은 원래 행 인덱스로 행을 선택한다. 동일한 코드 문자열을 다른 앵커에 연결하지 않는다.
- 생략 안내, 상단 압축 배너, 생략 구간 추적, 생략 범위 메타데이터, Edit Guard는 없다.
- Minimal 활성화로 추가되던 RTK system-prompt troubleshooting 안내도 삽입하지 않는다.
- RTK 자체의 기존 techniques/글자 수/줄 수/절감 통계는 유지한다. 생략 범위와는 무관하다.
- 일반 주석이 포함된 범위를 교체하면 그 주석이 삭제될 수 있으며, 이는 사용자가 허용한 동작이다.

문자열 및 실제 코드를 주석으로 오인하지 않는 보수적 처리는 유지한다.
Inline block comment, template/triple-quoted/raw literal, JSX로 보이는 구문, 비표준 줄 구분자,
Unicode escape 등 불확실한 구문은 필터링을 포기한다. Rust `r`/`br`/`cr` 및 C++ raw literal도 포함한다.
문서 주석, `@ts-*`, ESLint, `SAFETY:`, 라이선스, shebang 및 기존 중요 주석 예외도 유지한다.
완전한 lexer는 아니며, 모든 언어의 모든 중요 주석을 구분한다는 보장은 아니다.

중복 Pro 앵커, 혼합 형식, 알 수 없는 wrapper는 원문으로 반환한다.
**80줄 이하**, 명시적 `offset`/`limit`, 보호된 skill 읽기도 기존처럼 원문을 유지한다.
npm에 포함된 `SKILL.md`도 보호한다. 알 수 없는 언어(예: Nix)는 필터링하지 않는다.

Nix 설정은 Minimal ON, Smart/Hard Truncation OFF, Search Grouping OFF다.
선택적으로 truncation을 켜도 Pro 행 중간을 자르거나 새 앵커를 만들지 않는다.
앵커 출력의 truncation 안내도 생성하지 않는다. 일반 비앵커 출력의 선택적 truncation은 업스트림 동작을 유지한다.

**출력만 압축한다. 디스크의 기존 주석을 일괄 삭제하거나 신규 주석 작성을 차단하는 기능은 아니다.**

## 적용 및 복구

설치 위치 기본값: `~/.pi/agent/npm/node_modules/pi-rtk-optimizer`.
다른 위치는 `RTK_ROOT`로 지정한다.

```sh
node modules/pi-agent/rtk-optimizer/apply.mjs --check
node modules/pi-agent/rtk-optimizer/apply.mjs
node modules/pi-agent/rtk-optimizer/apply.mjs --rollback
```

0.9.0과 세 소스 파일의 정규화된 SHA-256을 검사한다. 다른 버전, 로컬 수정, 부분 적용 상태는 거부한다.
임시 디렉터리에서 zero-fuzz 정/역방향 patch와 체크섬을 검증한 뒤 교체한다. CRLF는 LF로 정규화한다.
원본 또는 현재 단순화 패치 상태만 인식한다. 이전 안내 메시지 포함 패치가 남은 다른 설치는
당시 스크립트로 원복하거나 패키지를 재설치한 뒤 적용해야 한다.

Home Manager activation은 고정 버전 Pro/RTK의 누락 패키지를 먼저 설치한 뒤 검증과 RTK 패치를 적용한다.
Postinstall hook은 아니므로 npm 재설치 후에는 적용 명령 또는 activation을 다시 실행해야 한다.
최초 설치도 switch 한 번으로 처리한다. Git flake 사용 시 새 파일을 모두 커밋해야 한다. 자세한 절차는 [`../BOOTSTRAP.md`](../BOOTSTRAP.md)를 참고한다.
적용/복구 후 Pi `/reload` 또는 재시작이 필요하다. 전체 `home-manager switch`는 실행하지 않았다.

## 테스트와 시각적 데모

```sh
node modules/pi-agent/rtk-optimizer/run-tests.mjs
node modules/pi-agent/rtk-optimizer/run-tests.mjs --demo
```

Node 22.19+ 및 `patch`가 필요하다. Pi의 `jiti`를 자동 탐색하며 `PI_JITI_PATH`로 지정할 수도 있다.
설치된 RTK 압축 로직 자체는 mock하지 않고, SDK의 경로 조회 함수 `getAgentDir`만 대체한다.

- 호환성 17개: 독립 실행, Pro/기존 앵커, 정확한 유지 행 출력, 중요 주석, exact read, skill,
  pagination, idempotence, literal/JSX/줄 구분자 보호, 안내 없는 truncation 예산.
- 설치기 4개: 반복 적용, 원복/재적용, 다른 버전 및 로컬 수정 거부.
- 기존 RTK 회귀 테스트 87개: output-compactor, command-rewriter, runtime-guard,
  additional-coverage, config-modal, index. 요구 동작이 달라진 기대값만 변경했다.
  재현용 `upstream-tests.patch`는 순정 0.9.0 테스트에 적용한다(설치기는 소스만 패치한다).
  CRLF 파일에 수동 적용할 때는 `patch --ignore-whitespace --fuzz=0 -p1 -d "$HOME/.pi/agent/npm/node_modules/pi-rtk-optimizer" -i "$PWD/modules/pi-agent/rtk-optimizer/upstream-tests.patch"`를 사용한다.
- Bun의 `node:test.mock.module` placeholder는 `bun-preload.ts`로 보완한다.
  예: `bun --preload ./modules/pi-agent/rtk-optimizer/bun-preload.ts ~/.pi/agent/npm/node_modules/pi-rtk-optimizer/src/output-compactor.test.ts`

데모는 일반 주석이 제거되고 중요 주석 및 코드 앵커는 남는 실제 출력을 표시한다.
81줄 fixture의 첫 9줄을 제외한 나머지는 테스트용 일반 주석이다. 출력은 다음과 같으며 안내는 붙지 않는다.

```text
ababc│
acabc│/** API contract: keep me */
adabc│// @ts-expect-error intentional test
aeabc│export function getUser(id: number) {
agabc│  return db.find(id);
ahabc│}
aiabc│// SAFETY: caller validates the id
```

전체 TypeScript typecheck, package-lock integrity 검사, 리로드 후 실세션 편집,
Billion Context까지 포함한 전체 라이브 처리 순서는 별도 검증하지 않았다.

주석 확장 두 개의 실제 소스 비교와 Home Manager 평가 방법은
[comment-extensions-review.md](./comment-extensions-review.md)에 정리했다. 두 확장 모두 설치하지 않았다.
