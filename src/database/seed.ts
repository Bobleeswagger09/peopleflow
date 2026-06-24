import { DataSource } from 'typeorm';
import { Employee } from '../employees/employee.entity';

const TENANT_ID = '00000000-0000-0000-0000-000000000001';

async function seed() {
  const ds = new DataSource({
    type: 'postgres',
    host: process.env.DATABASE_HOST ?? 'localhost',
    port: parseInt(process.env.DATABASE_PORT ?? '5432'),
    username: process.env.DATABASE_USER ?? 'peopleflow',
    password: process.env.DATABASE_PASSWORD ?? 'peopleflow',
    database: process.env.DATABASE_NAME ?? 'peopleflow',
    entities: [Employee],
    synchronize: false,
  });

  await ds.initialize();

  const repo = ds.getRepository(Employee);

  const existing = await repo.findOne({ where: { tenantId: TENANT_ID } });
  if (existing) {
    console.log('Seed data already present, skipping.');
    await ds.destroy();
    return;
  }

  await repo.save([
    {
      id: '00000000-0000-0000-0000-000000000011',
      tenantId: TENANT_ID,
      name: 'Alice Johnson',
      annualLeaveBalance: 20,
    },
    {
      id: '00000000-0000-0000-0000-000000000012',
      tenantId: TENANT_ID,
      name: 'Bob Smith',
      annualLeaveBalance: 5,
    },
  ]);

  console.log('Seed complete.');
  console.log(`Tenant ID: ${TENANT_ID}`);
  console.log('Employee IDs:');
  console.log('  Alice: 00000000-0000-0000-0000-000000000011 (20 days)');
  console.log('  Bob:   00000000-0000-0000-0000-000000000012 (5 days)');

  await ds.destroy();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
