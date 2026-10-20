import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('authentication_email_tokens')
@Index(['userId', 'purpose'])
@Index(['expiresAt'])
export class AuthenticationEmailToken {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  id: string;

  @Column({ type: 'varchar', length: 32 })
  purpose: 'email-verification' | 'password-reset';

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  fingerprint: string | null;

  @Column({ type: 'timestamp' })
  createdAt: Date;

  @Column({ type: 'timestamp' })
  expiresAt: Date;
}
