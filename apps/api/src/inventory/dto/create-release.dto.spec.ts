import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateReleaseDto } from './update-release.dto';

const problems = async (body: Record<string, unknown>) =>
  (await validate(plainToInstance(UpdateReleaseDto, body), { whitelist: true, forbidNonWhitelisted: true })).map(e => e.property);

describe('release weightG (packed grams, used for courier prices)', () => {
  it('accepts a whole number of grams', async () => {
    expect(await problems({ weightG: 450 })).toEqual([]);
  });

  it('accepts null so staff can clear it, and absence', async () => {
    expect(await problems({ weightG: null })).toEqual([]);
    expect(await problems({})).toEqual([]);
  });

  it.each([0, -5, 12.5, 'heavy'])('rejects %p', async bad => {
    expect(await problems({ weightG: bad })).toEqual(['weightG']);
  });
});
