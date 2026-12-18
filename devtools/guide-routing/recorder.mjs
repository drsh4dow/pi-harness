export const record =
	({ save, abort }) =>
	(pi) => {
		pi.on("before_agent_start", ({ systemPromptOptions }) => {
			save({ skills: systemPromptOptions.skills });
		});

		pi.on("before_provider_request", ({ payload }, ctx) => {
			if (abort === true) {
				ctx.abort();
			}

			save({ payload });
		});
	};
