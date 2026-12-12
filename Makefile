.DEFAULT_GOAL := help
.PHONY: help test test-e2e test-repeat test-evals eval-dashboard eval-skills update uninstall

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "} {printf "  %-10s %s\n", $$1, $$2}'

test: ## Type-check Agentkit, verify the runtime build and run the core tests with the coverage gate
	npm test

test-repeat: ## Run test files repeatedly (FILES="tests/a.test.mts ...", RUNS=20) to expose flaky tests
	npm run prepare:runtime
	node src/distribution/test-repeat.mts --runs $(or $(RUNS),20) $(FILES)

test-e2e: ## Run Control in a real Chromium on a seeded fake home (needs: npx playwright install chromium)
	npx playwright test --config tests/e2e/playwright.config.mts

tests/evals/node_modules/.package-lock.json: tests/evals/package.json tests/evals/package-lock.json
	npm --prefix tests/evals ci --ignore-scripts --no-audit --no-fund

test-evals: tests/evals/node_modules/.package-lock.json ## Type-check and run the offline eval tests
	npm --prefix tests/evals run typecheck
	npm --prefix tests/evals test

eval-dashboard: ## Generate the offline dashboard from saved skill eval reports
	node tests/evals/dashboard-export.mts

eval-skills: test-evals ## Run the opt-in Promptfoo skill behavior suite
	@status=0; npm --prefix tests/evals run eval || status=$$?; node tests/evals/dashboard-export.mts || exit $$?; exit $$status

update: ## Checkout the newest release tag and reinstall with the remembered plugin selection
	node hooks/runtime/install.mjs --update

uninstall: ## Remove agentkit wiring from every tool; user content and caches stay
	node hooks/runtime/install.mjs --uninstall
