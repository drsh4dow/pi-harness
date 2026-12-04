const shout = async (text: string): Promise<string> => {
	const loaded = await Promise.resolve(text);

	return loaded.toUpperCase();
};

export { shout };
