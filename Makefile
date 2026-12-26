.PHONY: configure up demo test down
configure:
	python3 scripts/configure.py
up:
	docker compose up --build -d
demo:
	docker compose -f compose.demo.yml up --build -d
test:
	cd server && uv run --extra test pytest
	cd web && npm run test && npm run build
down:
	docker compose down

.PHONY: e2e verify-container
e2e:
	npm run test:e2e
verify-container:
	python3 scripts/verify_container.py
