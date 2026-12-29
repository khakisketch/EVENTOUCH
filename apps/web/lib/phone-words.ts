/** 화면에 보일 때만 쓰는 전화번호 모양. 저장된 값은 숫자 그대로다. */
export function phoneWords(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (/^01\d{9}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  if (/^01\d{8}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return digits || phone;
}

/** 보내는 번호: 02-1234-5678, 031-123-4567, 1588-1234. */
export function callerWords(number: string): string {
  const digits = number.replace(/\D/g, "");
  const parts = /^02/.test(digits) ? /^(02)(\d{3,4})(\d{4})$/.exec(digits) : /^(\d{3})(\d{3,4})(\d{4})$/.exec(digits) ?? /^(\d{4})(\d{4})$/.exec(digits);
  return parts ? parts.slice(1).join("-") : number;
}
