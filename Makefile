.DEFAULT_GOAL := help
.PHONY: help test test-claude test-e2e test-evals eval-dashboard eval-skills

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "} {printf "  %-10s %s\n", $$1, $$2}'

test: ## Type-check Agentkit, verify the runtime build and run the core tests with the coverage gate
	npm test

test-claude: ## Run Claude Code UI tests against the packaged plugin
	npm run build
	@set -eu; root=$$(mktemp -d); trap 'rm -rf "$$root"' EXIT; \
		cp -R dist "$$root/agentkit"; \
		cp hooks/band/register.test.tsx "$$root/agentkit/hooks/band/"; \
		npm exec --yes --package=@anthropic-ai/claude-code@2.1.332 -- claude plugin test "$$root/agentkit"

test-e2e: ## Run Control in a real Chromium on a seeded fake home (needs: npx playwright install chromium)
	npm run build
	npx playwright test --config tests/e2e/playwright.config.mts

tests/evals/node_modules/.package-lock.json: tests/evals/package.json tests/evals/package-lock.json
	npm --prefix tests/evals ci --ignore-scripts --no-audit --no-fund

test-evals: tests/evals/node_modules/.package-lock.json ## Type-check and run the offline eval tests
	npm run build
	npm --prefix tests/evals run typecheck
	npm --prefix tests/evals test

eval-dashboard: ## Generate the offline dashboard from saved skill eval reports
	node tests/evals/dashboard-export.mts

eval-skills: test-evals ## Run the opt-in Promptfoo skill behavior suite
	@status=0; npm --prefix tests/evals run eval || status=$$?; node tests/evals/dashboard-export.mts || exit $$?; exit $$status
