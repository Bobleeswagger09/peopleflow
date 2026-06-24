import { IsEnum, IsString, IsOptional, Matches } from 'class-validator';
import { LeaveType } from '../leave-request.entity';

export class CreateLeaveRequestDto {
  @IsString()
  employeeId: string;

  @IsEnum(LeaveType)
  leaveType: LeaveType;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' })
  startDate: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'endDate must be YYYY-MM-DD' })
  endDate: string;

  @IsOptional()
  @IsString()
  reason?: string;
}
