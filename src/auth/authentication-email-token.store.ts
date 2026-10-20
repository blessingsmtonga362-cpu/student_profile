import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  AuthenticationStorage,
  type EmailTokenPurpose,
  type EmailTokenRecord,
  type EmailTokenStore,
} from '@nestjs/authentication';
import { Repository } from 'typeorm';
import { AuthenticationEmailToken } from './entities/authentication-email-token.entity';

const MAX_EMAIL_TOKENS = 10_000;

@Injectable()
export class AuthenticationEmailTokenStore implements EmailTokenStore {
  constructor(
    @InjectRepository(AuthenticationEmailToken)
    private readonly repository: Repository<AuthenticationEmailToken>,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ emailTokens: this });
  }

  async saveEmailToken(record: EmailTokenRecord): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(AuthenticationEmailToken);
      await repository.insert(record);
      await repository
        .createQueryBuilder()
        .delete()
        .where('"expiresAt" <= :createdAt', { createdAt: record.createdAt })
        .execute();

      const excess = await repository
        .createQueryBuilder('token')
        .select('token.id', 'id')
        .orderBy('token.expiresAt', 'ASC')
        .addOrderBy('token.id', 'ASC')
        .offset(MAX_EMAIL_TOKENS)
        .getRawMany<{ id: string }>();

      if (excess.length > 0) {
        await repository.delete(excess.map(({ id }) => id));
      }
    });
  }

  async consumeEmailToken(
    id: string,
    purpose: EmailTokenPurpose,
  ): Promise<EmailTokenRecord | undefined> {
    const result = await this.repository
      .createQueryBuilder()
      .delete()
      .where('"id" = :id AND "purpose" = :purpose', { id, purpose })
      .returning('*')
      .execute();

    const record = result.raw[0] as AuthenticationEmailToken | undefined;
    return record
      ? {
          id: record.id,
          purpose: record.purpose,
          userId: record.userId,
          email: record.email,
          fingerprint: record.fingerprint ?? undefined,
          createdAt: record.createdAt,
          expiresAt: record.expiresAt,
        }
      : undefined;
  }

  async deleteUserEmailTokens(
    userId: string,
    purpose: EmailTokenPurpose,
  ): Promise<void> {
    await this.repository.delete({ userId, purpose });
  }
}
