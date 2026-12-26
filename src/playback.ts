export function srtToVtt(text: string): string {
  const body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (body.startsWith('WEBVTT')) return body;
  return 'WEBVTT\n\n' + body.replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2');
}

export const isFinished = (position: number, duration: number) => position / duration >= 0.95;

export function resumeAt(saved: number | undefined, duration: number): number {
  if (!saved || saved < 10 || isFinished(saved, duration)) return 0;
  return saved;
}
