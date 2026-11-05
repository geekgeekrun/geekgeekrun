export class AiMatchRecord {
  id: number;
  encryptJobId: string;
  matchScore: number;
  explain?: string;
  reason?: string;
  thinkingContent?: string;
}
