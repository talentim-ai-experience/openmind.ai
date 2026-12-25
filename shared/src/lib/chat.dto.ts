import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import type { Message } from './types';

export class MessageDto {
  @IsIn(['user', 'assistant']) role!: 'user' | 'assistant';

  @IsString()
  @MinLength(1)
  @MaxLength(8000)
  @Matches(/\S/, {
    message: 'content must not be empty or whitespace only',
  })
  content!: string;
}

export class ChatDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(24)
  @ValidateNested({ each: true })
  @Type(() => MessageDto)
  messages!: MessageDto[];
}

export function validateContext(messages: Message[]) {
  if (
    messages.length % 2 !== 1 ||
    messages.some(
      (m, i) =>
        m.role !== (i % 2 === 0 ? 'user' : 'assistant') || !m.content.trim(),
    )
  ) {
    throw new BadRequestException(
      'Send alternating user and assistant messages, ending with a user message.',
    );
  }

  // UTF-8 bytes conservatively bound input tokens for both providers, including non-Latin text.
  if (Buffer.byteLength(JSON.stringify(messages), 'utf8') > 16000) {
    throw new BadRequestException(
      'This conversation has reached its context limit. Start a new chat.',
    );
  }
}
