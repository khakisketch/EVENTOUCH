/** 몇 명·몇 건인지 읽는 말. 천 명이 넘으면 「1,000명」. */
export const many = (count: number, unit: string): string => `${count.toLocaleString("ko-KR")}${unit}`;
