import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

@Entity('leave_audit_logs')
export class LeaveAuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'leave_request_id', type: 'varchar' })
  leaveRequestId!: string;

  @Column({ type: 'varchar' })
  action!: string;

  @Column({ name: 'actor_id', type: 'varchar' })
  actorId!: string;

  @Column({ name: 'before_status', type: 'varchar', nullable: true })
  beforeStatus!: string | null;

  @Column({ name: 'after_status', type: 'varchar' })
  afterStatus!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
