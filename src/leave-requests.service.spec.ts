import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { LeaveRequestsService } from './leave-requests/leave-requests.service';
import {
  LeaveRequest,
  LeaveStatus,
  LeaveType,
} from './leave-requests/leave-request.entity';
import { LeaveAuditLog } from './leave-requests/leave-audit-log.entity';
import { Employee } from './employees/employee.entity';

const TENANT_ID = 'tenant-001';
const EMPLOYEE_ID = 'employee-001';

const mockEmployee: Employee = {
  id: EMPLOYEE_ID,
  tenantId: TENANT_ID,
  name: 'Alice Johnson',
  annualLeaveBalance: 20,
  createdAt: new Date(),
};

const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().split('T')[0];
};

const dayAfterTomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  return d.toISOString().split('T')[0];
};

const futureDate = (daysAhead: number) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().split('T')[0];
};

describe('LeaveRequestsService', () => {
  let service: LeaveRequestsService;
  let leaveRequestRepo: any;
  let employeeRepo: any;
  let dataSource: any;

  beforeEach(async () => {
    const mockQb = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };

    leaveRequestRepo = {
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((entity) => Promise.resolve({ id: 'new-id', ...entity })),
      createQueryBuilder: jest.fn(() => mockQb),
    };

    const auditLogRepo = {
      save: jest.fn().mockResolvedValue({}),
    };

    employeeRepo = {
      findOne: jest.fn().mockResolvedValue(mockEmployee),
    };

    const mockManager = {
      createQueryBuilder: jest.fn(() => ({
        ...mockQb,
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      })),
      save: jest.fn((_, entity) => Promise.resolve(entity)),
    };

    dataSource = {
      transaction: jest.fn((cb) => cb(mockManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LeaveRequestsService,
        {
          provide: getRepositoryToken(LeaveRequest),
          useValue: leaveRequestRepo,
        },
        { provide: getRepositoryToken(LeaveAuditLog), useValue: auditLogRepo },
        { provide: getRepositoryToken(Employee), useValue: employeeRepo },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<LeaveRequestsService>(LeaveRequestsService);
  });

  describe('submit()', () => {
    it('successfully submits an annual leave request', async () => {
      const result = await service.submit(
        {
          employeeId: EMPLOYEE_ID,
          leaveType: LeaveType.ANNUAL,
          startDate: tomorrow(),
          endDate: dayAfterTomorrow(),
        },
        TENANT_ID,
      );
      expect(result).toBeDefined();
      expect(leaveRequestRepo.save).toHaveBeenCalled();
    });

    it('rejects when endDate is before startDate', async () => {
      await expect(
        service.submit(
          {
            employeeId: EMPLOYEE_ID,
            leaveType: LeaveType.ANNUAL,
            startDate: dayAfterTomorrow(),
            endDate: tomorrow(),
          },
          TENANT_ID,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects leave request entirely in the past', async () => {
      await expect(
        service.submit(
          {
            employeeId: EMPLOYEE_ID,
            leaveType: LeaveType.ANNUAL,
            startDate: '2020-01-01',
            endDate: '2020-01-05',
          },
          TENANT_ID,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects SICK leave without a reason', async () => {
      await expect(
        service.submit(
          {
            employeeId: EMPLOYEE_ID,
            leaveType: LeaveType.SICK,
            startDate: tomorrow(),
            endDate: tomorrow(),
          },
          TENANT_ID,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects SICK leave > 3 days with short reason', async () => {
      await expect(
        service.submit(
          {
            employeeId: EMPLOYEE_ID,
            leaveType: LeaveType.SICK,
            startDate: tomorrow(),
            endDate: futureDate(5),
            reason: 'short',
          },
          TENANT_ID,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects annual leave that exceeds balance', async () => {
      employeeRepo.findOne.mockResolvedValueOnce({
        ...mockEmployee,
        annualLeaveBalance: 2,
      });
      await expect(
        service.submit(
          {
            employeeId: EMPLOYEE_ID,
            leaveType: LeaveType.ANNUAL,
            startDate: tomorrow(),
            endDate: futureDate(10),
          },
          TENANT_ID,
        ),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('rejects overlapping leave request', async () => {
      const mockQbWithOverlap = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest
          .fn()
          .mockResolvedValue({
            id: 'existing-id',
            status: LeaveStatus.PENDING,
          }),
      };
      leaveRequestRepo.createQueryBuilder.mockReturnValue(mockQbWithOverlap);

      await expect(
        service.submit(
          {
            employeeId: EMPLOYEE_ID,
            leaveType: LeaveType.ANNUAL,
            startDate: tomorrow(),
            endDate: dayAfterTomorrow(),
          },
          TENANT_ID,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('approve()', () => {
    it('approves a pending leave request and deducts balance', async () => {
      const pendingRequest = {
        id: 'req-1',
        tenantId: TENANT_ID,
        employeeId: EMPLOYEE_ID,
        leaveType: LeaveType.ANNUAL,
        daysRequested: 3,
        status: LeaveStatus.PENDING,
      };

      const mockManager = {
        createQueryBuilder: jest
          .fn()
          .mockReturnValueOnce({
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(pendingRequest),
          })
          .mockReturnValueOnce({
            update: jest.fn().mockReturnThis(),
            set: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({ affected: 1 }),
          }),
        save: jest.fn((_, entity) => Promise.resolve(entity)),
      };

      dataSource.transaction.mockImplementationOnce((cb) => cb(mockManager));

      const result = await service.approve('req-1', TENANT_ID, 'manager-001');
      expect(result.status).toBe(LeaveStatus.APPROVED);
    });

    it('is idempotent — returns approved request without double-deducting', async () => {
      const alreadyApproved = {
        id: 'req-1',
        status: LeaveStatus.APPROVED,
        leaveType: LeaveType.ANNUAL,
        daysRequested: 3,
      };

      const mockManager = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(alreadyApproved),
        }),
        save: jest.fn(),
      };

      dataSource.transaction.mockImplementationOnce((cb) => cb(mockManager));

      const result = await service.approve('req-1', TENANT_ID, 'manager-001');
      expect(mockManager.save).not.toHaveBeenCalled();
      expect(result.status).toBe(LeaveStatus.APPROVED);
    });

    it('throws ConflictException when trying to approve a rejected request', async () => {
      const mockManager = {
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest
            .fn()
            .mockResolvedValue({ id: 'req-1', status: LeaveStatus.REJECTED }),
        }),
      };

      dataSource.transaction.mockImplementationOnce((cb) => cb(mockManager));

      await expect(
        service.approve('req-1', TENANT_ID, 'manager-001'),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('reject()', () => {
    it('rejects a pending request with a comment', async () => {
      leaveRequestRepo.findOne.mockResolvedValueOnce({
        id: 'req-1',
        status: LeaveStatus.PENDING,
      });

      await service.reject(
        'req-1',
        TENANT_ID,
        { comment: 'Team is at full capacity' },
        'manager-001',
      );
      expect(leaveRequestRepo.save).toHaveBeenCalled();
    });

    it('throws when trying to reject an already approved request', async () => {
      leaveRequestRepo.findOne.mockResolvedValueOnce({
        id: 'req-1',
        status: LeaveStatus.APPROVED,
      });

      await expect(
        service.reject(
          'req-1',
          TENANT_ID,
          { comment: 'Too late' },
          'manager-001',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('throws NotFoundException for unknown request', async () => {
      leaveRequestRepo.findOne.mockResolvedValueOnce(null);

      await expect(
        service.reject(
          'nonexistent',
          TENANT_ID,
          { comment: 'nope' },
          'manager-001',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
