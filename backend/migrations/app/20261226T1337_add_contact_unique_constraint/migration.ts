#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2b024c364617acaec6452a4954b53a1b815c7110611862bf3efc2697d0cd107f/contract';
import startContract from '../../snapshots/2b024c364617acaec6452a4954b53a1b815c7110611862bf3efc2697d0cd107f/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/bba29ead32d467d015705aee005c0ca5fb892d2bb2a27ff5f9a5cff2121d4d73/contract';
import endContract from '../../snapshots/bba29ead32d467d015705aee005c0ca5fb892d2bb2a27ff5f9a5cff2121d4d73/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addUnique({
        schema: 'public',
        table: 'Contact',
        constraint: 'Contact_contact_type_normalized_value_key',
        columns: ['contact_type', 'normalized_value'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
