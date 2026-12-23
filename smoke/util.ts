export function isEven(n: number): boolean {
  return n % 2 === 0;
}

export function sum(values: number[]): number {
  return values.reduce((total, v) => total + v, 0);
}
