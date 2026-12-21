import { Request } from 'express';

export class Helpers {
  // Express 5 types route params as string | string[] (arrays come from wildcard segments).
  // Every route here uses named segments only, so each param is a single string.
  static params(req: Request): Record<string, string> {
    return req.params as Record<string, string>;
  }

  static firstLetterUppercase(str: string): string {
    const valueString = str.toLowerCase();
    return valueString
      .split(' ')
      .map((value: string) => `${value.charAt(0).toUpperCase()}${value.slice(1).toLowerCase()}`)
      .join(' ');
  }

  static lowerCase(str: string): string {
    return str.toLowerCase();
  }

  static generateRandomIntegers(integerLength: number): number {
    const characters = '0123456789';
    let result = ' ';
    const charactersLength = characters.length;
    for (let i = 0; i < integerLength; i++) {
      result += characters.charAt(Math.floor(Math.random() * charactersLength));
    }
    return parseInt(result, 10);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  static parseJson(prop: string): any {
    try {
      JSON.parse(prop);
    } catch {
      return prop;
    }
    return JSON.parse(prop);
  }

  static isDataURL(value: string): boolean {
    const dataUrlRegex = /^\s*data:([a-z]+\/[a-z0-9-+.]+(;[a-z-]+=[a-z0-9-]+)?)?(;base64)?,([a-z0-9!$&',()*+;=\-._~:@\\/?%\s]*)\s*$/i;
    return dataUrlRegex.test(value);
  }

  static shuffle(list: string[]): string[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  static escapeRegex(text: string): string {
    return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
  }

  // A 1-based page as a Mongo skip/limit and an inclusive Redis ZRANGE start/end, each exactly pageSize long.
  static page(page: string, pageSize: number): { skip: number; limit: number; start: number; end: number } {
    const pageNumber: number = Math.max(parseInt(page, 10) || 1, 1);
    const skip: number = (pageNumber - 1) * pageSize;
    return { skip, limit: pageSize, start: skip, end: skip + pageSize - 1 };
  }
}
