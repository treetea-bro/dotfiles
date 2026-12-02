# 주석 확장 소스 비교 및 선정

## 선정

**두 확장 모두 설치하지 않는다.** 현재 수정은 대부분 Hashline Pro의 `replace`, `insert`,
`replace_match`, `copy`, `move`로 수행한다. 두 확장의 주석 검사 hook은 이 도구들을 처리하지 않는다.
RTK Minimal은 읽기 출력의 주석만 줄이고 디스크를 정리하거나 신규 주석을 차단하지 않는다.

권장 운영은 기존 지침에 짧은 정책 한 줄을 두고, 기존 주석 정리는 필요한 파일에서 명시적으로 수행하는 것이다.
필요할 때만 언어별 ast-grep/CI 검사로 강화한다. 자동 삭제 확장이나 별도 Edit Guard는 추가하지 않는다.

권장 정책(현재 설정에 자동 삽입하지 않음):

> 자명한 설명 주석 대신 명확한 이름과 구조를 사용한다. 라이선스, 컴파일러·도구 지시문,
> API 계약 및 필수 안전 근거는 보존한다.

## 분석 대상

npm 배포 tarball의 실제 소스를 읽었다. 사용자 Pi에는 설치하지 않았다.

| 패키지 | 분석 버전 | npm gitHead / 저장소 |
|---|---|---|
| `pi-comment-checker` | 0.5.2 | `e78ef3e21ebc35b528a66f99eaef5fa3f88e01fb`, https://github.com/djdembeck/pi-comment-checker |
| `@aaronkyriesenbach/pi-clean-comments` | 0.11.0 | `e0f5a785c105b87d3e5f2261287920415adea647`, https://github.com/aaronkyriesenbach/pi-packages/tree/main/packages/pi-clean-comments |

별도 Go `comment-checker` 엔진도 commit `311565fc9380579449ae34a8ab4c2cd386da840c`의 소스를 확인했다.
npm 패키지가 그 엔진 버전을 고정하거나 바이너리를 포함하는 것은 아니다.

## 비교

| 항목 | pi-comment-checker | pi-clean-comments |
|---|---|---|
| Hashline Pro 7.2.1 | Pro 편집 도구 검사 안 함. `write`는 검사 가능 | Pro 편집 도구 검사 안 함. `write`는 처리 가능 |
| 신규 주석 | 인식하는 write/edit 호출을 실행 전에 차단 | 기본 nudge: 결과에 경고. gate: 임계값 초과 주석 블록 자동 제거 |
| 사후 검사 | edit 결과에 오류 표시. 이미 실행한 편집은 롤백 안 함 | 인식하는 edit/write 결과에 주석 인용 및 수정·정당화 안내 |
| 기존 코드 검사 | `/check-comments [path]` 재귀 검사, 삭제 없음 | 저장소 검사/일괄 정리 명령 없음 |
| 기존 코드 제거 | 없음 | 전체 write 본문에 포함된 기존 주석은 gate로 제거될 수 있음 |
| 중요 주석 | 엔진은 BDD·지시문·shebang 예외. 일반 라이선스/API/SAFETY 예외 없음 | 일부 shebang/Dockerfile 지시문 예외. 일반 라이선스/JSDoc/linter/SAFETY 예외 없음 |
| 구현 | 외부 Go 바이너리 + Tree-sitter | 행 시작 토큰 기반 휴리스틱, 완전한 parser 아님 |
| 기본 반복 정책 prompt | 없음 | 없음 |
| 추가 토큰 | 위반 주석 목록과 수정 지시 | 주석 인용과 블록별 정당화 지시. 예외 tool 활성화 시 schema/지침/승인 왕복 추가 |
| ast-grep 호출 | 없음 | 없음 |

Checker의 `tool_call`은 도구명이 `write`/`edit`인지 먼저 검사한다.
`edit` 입력은 `edits[]`의 old/new text 쌍을 기대하며, 결과 hook도 `edit`만 본다.
문서의 hashline/patch 지원 설명은 **도구명이 edit인 경우의 결과 형식 지원**이지 Pro의 별도 도구명 지원이 아니다.

Clean도 `bash`/`write`/`edit`만 검사한다. 기본 설정은 다음과 같다.

```json
{
  "enforcement": "nudge",
  "threshold": 2,
  "allowAgentBypassRequest": false,
  "bashFileWrites": "block",
  "bypassRequestTimeoutSeconds": 300
}
```

Gate는 연속 주석 블록 길이가 threshold보다 **클 때** 전체 행을 삭제한다. `0`이면 검출된 모든 블록이 대상이다.
중요도 판단이 아니므로 이번 보존 요구에 맞지 않는다. 닫는 주석 구분자와 코드가 한 행에 있는 경우도 위험하다.
기본 nudge에서도 bash 파일 쓰기 차단은 별도로 켜져 있다. 휴리스틱이라 완전한 차단도 아니다.

Checker npm 패키지는 별도 `comment-checker` 바이너리가 필요하며 실패하면 검사를 통과시키는 fail-open 동작이다.
Tree-sitter로 주석을 찾지만 필요한 설계 의도까지 판단하지 않는다.
재귀 검사 대상 확장자에는 `.nix`, `.yaml`, `.yml`, `.toml`이 없고, 확인한 Go 엔진에도 Nix 지원이 없다.
Clean은 Nix 주석을 인식하므로 gate 사용 시 필요한 Nix 주석까지 제거할 수 있다.

## 토큰과 ast-grep

두 확장 모두 무조건 `before_agent_start` 정책을 추가하지는 않는다.
그러나 검사 실패·nudge 시 주석 원문을 다시 모델에 제공하고 추가 수정을 요구하므로 무토큰은 아니다.
Clean의 안내는 블록별이며 별도 출력 상한이 없다. 수치적인 토큰 절감/증가는 측정하지 않았다.

ast-grep과 겹치는 부분은 구조적 주석 검출이다. 필요하면 명시적으로 실행하는 언어별 규칙으로 대체할 수 있지만,
중요 주석 판단과 모든 언어 지원이 자동 해결되지는 않는다. 특히 Nix 지원은 별도 확인해야 한다.
이 저장소에서 ast-grep 설정은 발견하지 못했고 조사 환경 PATH에도 ast-grep과 Go checker가 없었다.
새 종속성을 설치하기보다 기존 lint/CI 체계가 있다면 거기에 최소 규칙을 넣는 편이 낫다.

## Home Manager: 향후 평가 시에만

현재 `modules/pi-agent/pi-agent.nix`에는 아래 패키지와 설정을 **추가하지 않았다**.

확장을 평가할 경우 `programs.pi-coding-agent.settings.packages`에 둘 중 하나만 추가한다.

```nix
"npm:pi-comment-checker@0.5.2"
"npm:@aaronkyriesenbach/pi-clean-comments@0.11.0"
```

Checker는 npm 설치만으로 완결되지 않는다. 외부 Go 바이너리도 별도 derivation으로 빌드·버전 고정하여
`home.packages`/PATH에 제공해야 한다. 이 보고서는 해당 바이너리의 Nix 빌드 및 실행 호환성까지 검증하지 않았다.
Checker는 구 `@mariozechner/pi-coding-agent` peer를 선언한다(type-only import이므로 그것만으로 실패를 단정할 수는 없다).

Clean을 비파괴적으로 평가하려면 다음처럼 사용자 설정을 선언할 수 있다.

```nix
home.file.".pi/agent/extensions/pi-clean-comments.json".text = builtins.toJSON {
  enforcement = "nudge";
  threshold = 2;
  allowAgentBypassRequest = false;
  bashFileWrites = "off";
};
```

프로젝트별 `<cwd>/.pi/pi-clean-comments.json`이 키 단위로 덮어쓴다.
Home Manager 관리 파일은 읽기 전용이므로 Nix에서 변경해야 한다.
이 설정도 Pro 편집을 검사하지 못하고 피드백 토큰을 추가하므로 현재 권장 구성은 아니다.

## 실제 소스의 근거 위치

배포 tarball 기준 상대 경로와 행 번호:

- Checker `extensions/index.ts:1324–1399`: 도구명 필터 및 호출/결과 hook.
- Checker `extensions/index.ts:429–450,513–595,1162–1219`: 입력/결과 schema.
- Checker `extensions/index.ts:624–687,1024–1119,1575–1654`: 확장자 및 재귀 검사.
- Checker `extensions/index.ts:52–174,324–354`: 바이너리 실행 및 위반 안내.
- Go `cmd/comment-checker/main.go:113–175,207–261`, `pkg/filters/{bdd,directive}.go`: 실제 예외 체인.
- Clean `extensions/index.ts:622–674`: 도구명 hook 및 결과 안내.
- Clean `extensions/index.ts:242–294,345–402,438–461,509–567`: 검출, 출력, 제거 및 입력 변경.
- Clean `extensions/config.ts:23–37,101–120`: 기본값 및 사용자/프로젝트 설정 병합.
- Clean `extensions/request-comment-exception.ts:17–108,151–165`: 선택적 예외 도구.
- 설치된 Pro `index.ts:153–175,207`: vanilla edit 제거.
- 설치된 Pro `src/{replace,insert,replace-match,copy-move,replace-undo}.ts`: 별도 도구 등록.

소스 분석 결과이며, 두 확장을 설치한 라이브 세션 E2E 시험은 하지 않았다.
