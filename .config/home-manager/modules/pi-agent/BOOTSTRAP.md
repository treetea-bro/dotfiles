# 다른 PC에서 적용하기

이 저장소의 새 파일까지 커밋·푸시한 후, 대상 PC에서 pull하고 평소 사용하는 Home Manager 구성으로 `switch`한다. Pi를 재시작한다. 별도의 최초 Pi 실행이나 두 번째 switch는 필요하지 않다. 대상 PC의 Home Manager 설정에서 `pi-agent.nix`를 import해야 한다.

## 실행 순서

`home.activation.bootstrapPiEditing` 한 단계가 `linkGeneration` 뒤에 실행된다.

1. 설치된 Pro/RTK의 버전 및 기존 소스 체크섬을 먼저 검증한다.
2. 누락된 `pi-hashline-edit-pro@7.2.1`, `pi-rtk-optimizer@0.9.0`만 Pi의 npm prefix에 설치한다.
3. Pro 소스를 재검증하고 기존 RTK 설치기를 호출해 패치를 적용한다.

기존의 별도 검증/패치 activation 두 개를 이 단계로 통합했다. 새 구현은 `bootstrap.mjs` 한 파일이며, 기존 검증기와 RTK 패치 설치기를 그대로 재사용한다. Pro, Comment Policy, RTK 런타임 구현은 변경하지 않는다.

- 홈 경로는 `config.home.homeDirectory`에서 생성한다.
- Node/npm/patch/ast-grep 경로는 대상 플랫폼의 Nix 패키지에서 생성한다.
- 패키지가 모두 설치되어 있으면 npm을 호출하지 않는다. 다른 확장을 업데이트하는 `pi update --extensions`도 실행하지 않는다.
- npm lifecycle scripts는 실행하지 않는다. 이 두 배포 패키지는 별도 빌드가 필요 없으며, RTK 패치는 검증 후 명시적으로 적용한다.
- Pi 호스트 peer 패키지를 중복 설치하지 않도록 Pi와 동일하게 `--legacy-peer-deps`를 사용한다.
- 기존 npm 프로젝트·lockfile을 삭제하지 않고 갱신하며, 누락 패키지는 `--save-exact`로 기록한다.
- 알 수 없는 버전/소스 수정은 자동 덮어쓰기하지 않고 activation을 실패시킨다. 내용을 검토하고 선언된 버전을 명시적으로 재설치한 후 switch한다.
- npm 재설치로 RTK 패치가 없어졌다면 switch를 다시 실행하면 재적용한다.
- Home Manager dry-run은 표준 `run`을 사용하므로 설치/패치를 수행하지 않는다.

## 검증

```sh
node --test modules/pi-agent/bootstrap.test.mjs
```

실제 npm 설치를 사용하는 테스트이며 최초 실행에는 레지스트리 접속 또는 npm 캐시가 필요하다. 임시 prefix는 사용자의 설치와 분리한다.

검증 결과:

- 빈 prefix에 고정 패키지 설치 및 RTK 패치: 통과.
- 재실행 시 존재하지 않는 npm 경로를 지정해도 성공: npm 호출 없음, lockfile 불변.
- 수정된 Pro 소스 감지 및 원문 미변경: 통과.
- 다른 설치 버전 자동 교체 거부: 통과.
- 최초 설치 실패를 조용히 건너뛰지 않고 activation 실패로 전달: 통과.
- Home Manager activation derivation 재빌드: 통과.
- Home Manager가 생성한 **bootstrap activation 단계만** 별도의 빈 홈 경로에서 실제 실행하고 재실행: 통과.
- 이 단계로 새로 설치한 Pro/RTK를 대상으로 Comment Policy 단위 **23개**, 실제 SDK AgentSession 통합 **28개**: 통과. 통합의 Billion Context와 SDK는 기존 설치를 재사용했고 모델 응답은 결정적 transport를 사용했다. 외부 LLM 호출은 하지 않았다.

## 범위와 한계

최초 설치에는 npm 레지스트리 접근 또는 캐시가 필요하다. 이 작업은 Nix activation에서 실행되는 npm 설치이며, npm 의존성 전체를 고정 출력 Nix derivation으로 패키징한 것은 아니다. Pro/RTK 최상위 버전과 편집 호환성이 의존하는 소스 체크섬을 고정하며, 전이 npm 의존성 전체의 동일성을 보장하는 전역 lockfile은 추가하지 않았다.

Billion Context 등 관련 없는 확장은 기존 Pi 설정/패키지 관리가 담당한다. 부트스트랩은 두 필수 편집 패키지만 준비한다.

현재 macOS에서 격리된 최초 설치, Nix 생성 단계 실행, SDK 통합을 검증했다. 다른 물리 PC/Linux 및 사용자의 전체 `home-manager switch`는 실행하지 않았다. 다른 PC에서는 해당 PC의 flake/사용자 설정과 인증을 사용해야 한다. 이 작업 자체는 Git commit/push를 하지 않는다.
