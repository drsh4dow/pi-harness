const shout = async (text: string): Promise<string> =>
	Promise.resolve(text).then((loaded) => loaded.toUpperCase());

export { shout };
