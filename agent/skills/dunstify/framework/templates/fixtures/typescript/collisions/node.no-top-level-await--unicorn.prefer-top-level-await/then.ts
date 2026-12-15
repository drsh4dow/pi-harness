const greeting = Promise.resolve("hello").then((text) => text.toUpperCase());

export { greeting };
