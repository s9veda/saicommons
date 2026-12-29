import { defineConfig, triggers } from "cf/config";

export default defineConfig({
	worker: {
		name: "saicommons-web",
		compatibilityDate: "2026-12-08",
		assets: {
			notFoundHandling: "single-page-application",
		},
		triggers: [
			triggers.fetch({
				pattern: "saicommons.s9veda.org/*",
				zone: "s9veda.org",
			}),
		],
	},
});
