import { IsEnum, IsOptional, IsString } from 'class-validator';
import { LeaveStatus } from '../leave-request.entity';

export class FilterLeaveRequestDto {
  @IsOptional()
  @IsEnum(LeaveStatus)
  status?: LeaveStatus;

  @IsOptional()
  @IsString()
  employeeId?: string;
}
