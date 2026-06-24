import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { LeaveRequest, LeaveStatus, LeaveType } from './leave-request.entity';
import { LeaveAuditLog } from './leave-audit-log.entity';
import { Employee } from '../employees/employee.entity';
import { CreateLeaveRequestDto } from './dto/create-leave-request.dto';
import { RejectLeaveRequestDto } from './dto/reject-leave-request.dto';
import { FilterLeaveRequestDto } from './dto/filter-leave-request.dto';

@Injectable()
export class LeaveRequestsService {
  constructor(
    @InjectRepository(LeaveRequest)
    private readonly leaveRequestRepo: Repository<LeaveRequest>,
    @InjectRepository(LeaveAuditLog)
    private readonly auditLogRepo: Repository<LeaveAuditLog>,
    @InjectRepository(Employee)
    private readonly employeeRepo: Repository<Employee>,
    private readonly dataSource: DataSource,
  ) {}

  private calculateDays(startDate: string, endDate: string): number {
    const start = new Date(startDate);
    const end = new Date(endDate);
    const diffMs = end.getTime() - start.getTime();
    return Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
  }

  async submit(
    dto: CreateLeaveRequestDto,
    tenantId: string,
  ): Promise<LeaveRequest> {
    const { employeeId, leaveType, startDate, endDate, reason } = dto;

    // Validate date range
    if (endDate < startDate) {
      throw new BadRequestException('endDate must be on or after startDate');
    }

    // Validate not entirely in the past
    const today = new Date().toISOString().split('T')[0];
    if (endDate < today) {
      throw new BadRequestException(
        'Leave request cannot be entirely in the past',
      );
    }

    // Validate reason requirements
    if (
      (leaveType === LeaveType.SICK || leaveType === LeaveType.UNPAID) &&
      !reason
    ) {
      throw new BadRequestException(
        `reason is required for ${leaveType} leave`,
      );
    }

    // SICK leave > 3 days requires reason >= 20 chars
    const days = this.calculateDays(startDate, endDate);
    if (leaveType === LeaveType.SICK && days > 3) {
      if (!reason || reason.length < 20) {
        throw new BadRequestException(
          'SICK leave longer than 3 days requires a reason of at least 20 characters',
        );
      }
    }

    // Verify employee exists in this tenant
    const employee = await this.employeeRepo.findOne({
      where: { id: employeeId, tenantId },
    });
    if (!employee) {
      throw new NotFoundException(`Employee ${employeeId} not found`);
    }

    // Check annual leave balance
    if (leaveType === LeaveType.ANNUAL) {
      if (employee.annualLeaveBalance < days) {
        throw new UnprocessableEntityException(
          `Insufficient annual leave balance. Requested: ${days}, Available: ${employee.annualLeaveBalance}`,
        );
      }
    }

    // Check for overlapping PENDING or APPROVED requests
    const overlap = await this.leaveRequestRepo
      .createQueryBuilder('lr')
      .where('lr.employee_id = :employeeId', { employeeId })
      .andWhere('lr.tenant_id = :tenantId', { tenantId })
      .andWhere('lr.status IN (:...statuses)', {
        statuses: [LeaveStatus.PENDING, LeaveStatus.APPROVED],
      })
      .andWhere('lr.start_date <= :endDate', { endDate })
      .andWhere('lr.end_date >= :startDate', { startDate })
      .getOne();

    if (overlap) {
      throw new ConflictException(
        `Employee already has an overlapping ${overlap.status} leave request (id: ${overlap.id})`,
      );
    }

    const leaveRequest = this.leaveRequestRepo.create({
      tenantId,
      employeeId,
      leaveType,
      startDate,
      endDate,
      daysRequested: days,
      reason: reason ?? null,
      status: LeaveStatus.PENDING,
    });

    return this.leaveRequestRepo.save(leaveRequest);
  }

  async approve(
    requestId: string,
    tenantId: string,
    approverId: string,
  ): Promise<LeaveRequest> {
    return this.dataSource.transaction(async (manager) => {
      // Lock the row to prevent concurrent approvals
      const request = await manager
        .createQueryBuilder(LeaveRequest, 'lr')
        .setLock('pessimistic_write')
        .where('lr.id = :id', { id: requestId })
        .andWhere('lr.tenant_id = :tenantId', { tenantId })
        .getOne();

      if (!request) {
        throw new NotFoundException(`Leave request ${requestId} not found`);
      }

      // Idempotency: already approved, return as-is
      if (request.status === LeaveStatus.APPROVED) {
        return request;
      }

      if (request.status !== LeaveStatus.PENDING) {
        throw new ConflictException(
          `Cannot approve a leave request with status: ${request.status}`,
        );
      }

      // Deduct balance for ANNUAL leave atomically
      if (request.leaveType === LeaveType.ANNUAL) {
        const updated = await manager
          .createQueryBuilder()
          .update(Employee)
          .set({
            annualLeaveBalance: () =>
              `annual_leave_balance - ${request.daysRequested}`,
          })
          .where('id = :id', { id: request.employeeId })
          .andWhere('annual_leave_balance >= :days', {
            days: request.daysRequested,
          })
          .execute();

        if (updated.affected === 0) {
          throw new UnprocessableEntityException(
            'Insufficient leave balance at time of approval',
          );
        }
      }

      request.status = LeaveStatus.APPROVED;
      request.approvedBy = approverId;
      request.approvedAt = new Date();

      await manager.save(LeaveRequest, request);

      await manager.save(LeaveAuditLog, {
        leaveRequestId: request.id,
        action: 'APPROVED',
        actorId: approverId,
        beforeStatus: LeaveStatus.PENDING,
        afterStatus: LeaveStatus.APPROVED,
      });

      return request;
    });
  }

  async reject(
    requestId: string,
    tenantId: string,
    dto: RejectLeaveRequestDto,
    actorId: string,
  ): Promise<LeaveRequest> {
    const request = await this.leaveRequestRepo.findOne({
      where: { id: requestId, tenantId },
    });

    if (!request) {
      throw new NotFoundException(`Leave request ${requestId} not found`);
    }

    if (request.status !== LeaveStatus.PENDING) {
      throw new ConflictException(
        `Cannot reject a leave request with status: ${request.status}`,
      );
    }

    request.status = LeaveStatus.REJECTED;
    request.rejectionComment = dto.comment;

    await this.leaveRequestRepo.save(request);

    await this.auditLogRepo.save({
      leaveRequestId: request.id,
      action: 'REJECTED',
      actorId,
      beforeStatus: LeaveStatus.PENDING,
      afterStatus: LeaveStatus.REJECTED,
    });

    return request;
  }

  async findAll(
    tenantId: string,
    filters: FilterLeaveRequestDto,
  ): Promise<LeaveRequest[]> {
    const qb = this.leaveRequestRepo
      .createQueryBuilder('lr')
      .where('lr.tenant_id = :tenantId', { tenantId })
      .orderBy('lr.created_at', 'DESC');

    if (filters.status) {
      qb.andWhere('lr.status = :status', { status: filters.status });
    }

    if (filters.employeeId) {
      qb.andWhere('lr.employee_id = :employeeId', {
        employeeId: filters.employeeId,
      });
    }

    return qb.getMany();
  }
}
