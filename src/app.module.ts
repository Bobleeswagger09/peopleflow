import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Employee } from './employees/employee.entity';
import { LeaveRequest } from './leave-requests/leave-request.entity';
import { LeaveAuditLog } from './leave-requests/leave-audit-log.entity';
import { EmployeesModule } from './employees/employees.module';
import { LeaveRequestsModule } from './leave-requests/leave-requests.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DATABASE_HOST ?? 'localhost',
      port: parseInt(process.env.DATABASE_PORT ?? '5432'),
      username: process.env.DATABASE_USER ?? 'peopleflow',
      password: process.env.DATABASE_PASSWORD ?? 'peopleflow',
      database: process.env.DATABASE_NAME ?? 'peopleflow',
      entities: [Employee, LeaveRequest, LeaveAuditLog],
      synchronize: false,
    }),
    EmployeesModule,
    LeaveRequestsModule,
  ],
})
export class AppModule {}
