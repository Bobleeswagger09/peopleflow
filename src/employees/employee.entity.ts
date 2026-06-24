import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity('employees')
export class Employee {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tenant_id' })
  tenantId: string;

  @Column()
  name: string;

  @Column({ name: 'annual_leave_balance', default: 20 })
  annualLeaveBalance: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
