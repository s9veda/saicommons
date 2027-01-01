import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "saicommons-api",
		compatibilityDate: "2026-11-07",
		entrypoint: "index.ts",
		env: {
			BHAJAN_STUDIO_API: bindings.worker({
				worker: "saibhajanstudio-api",
			}),
			MANTRA_JAPAM_API: bindings.worker({
				worker: "saimantrajapam-api",
			}),
			SAICALENDAR_API: bindings.worker({
				worker: "saicalendar-api",
			}),
		},
	},
});
