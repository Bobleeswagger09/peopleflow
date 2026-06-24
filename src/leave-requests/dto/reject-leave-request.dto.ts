import { IsString, MinLength } from 'class-validator';

export class RejectLeaveRequestDto {
  @IsString()
  @MinLength(1, { message: 'comment is required' })
  comment: string;
}
