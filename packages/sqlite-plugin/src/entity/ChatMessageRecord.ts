export class ChatMessageRecord {
  mid: number;
  encryptFromUserId: string;
  encryptToUserId: string;
  time: Date | null;
  type?: 'text' | 'image' | 'resume';
  style?: 'sent' | 'received';
  text: string;
  imageUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
}