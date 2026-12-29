---
name: kkumdream-backend
description: FastAPI·Supabase/PostgreSQL 쿼리, Fly.io 이미지 워커, R2 저장 또는 생성 비용 문제를 다룰 때 사용한다.
metadata:
  version: "1.0.0"
---

backend/app/workers/image_worker.py의 run_once는 pending 행을 SELECT FOR UPDATE SKIP LOCKED로 선점하고 running과 attempt_count를 커밋한 뒤 생성·저장을 호출한다. 생성 직후, R2 저장 직후, 마지막 커밋 직전의 프로세스 종료를 나눠 생각한다. running이 남거나 같은 외부 생성 비용이 두 번 발생하는지 확인한다.

dream.image_status, job.status, AiGenerationLog와 원본·썸네일 URL이 각 실패 지점에서 어떻게 남는지 표로 비교한다. 재시도 한도와 비용 추정은 실제 호출 결과에 맞춰 검증한다. 테스트에는 대역을 사용한다. backend/fly.toml에서 배포 시 release_command로 Alembic이 운영 DB에 실행되고 worker는 별도 프로세스이므로(worker가 1분 넘게 집지 않은 작업은 web의 run_image_backup_loop가 처리한다) 로컬 검증에 운영 시작 명령을 사용하지 않는다.
