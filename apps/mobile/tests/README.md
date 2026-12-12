# Mobile tests

**Overview.** Dependency-free native policy and protocol checks using synthetic data.

## What's here

| Path | What it is |
| --- | --- |
| [run.sh](run.sh) | Runs Java checks and, on macOS, Swift checks and project validation |
| [addresses.txt](addresses.txt) | Shared positive and negative destination examples |
| [PolicyTest.java](PolicyTest.java) | Android address, subnet, token, multipart, input limits, page corners and image quality |
| [main.swift](main.swift) | iPhone address, subnet, status and receipt integrity cases |

## Extending

Run `make mobile-test` from the repository root with `JAVA_HOME` set. Add shared address cases with a leading plus for allowed or minus for refused. Keep [hardware checks](../) separate.
