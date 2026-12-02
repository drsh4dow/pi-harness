const state = { greeting: "" };

(async (): Promise<void> => {
	state.greeting = await Promise.resolve("hello");
})();

export { state };
