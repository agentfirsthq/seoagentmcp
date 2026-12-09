declare module '*.md?raw' {
  const text: string;
  export default text;
}

declare module '*.d.ts?raw' {
  const text: string;
  export default text;
}
