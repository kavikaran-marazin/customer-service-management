#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2b024c364617acaec6452a4954b53a1b815c7110611862bf3efc2697d0cd107f/contract';
import endContract from '../../snapshots/2b024c364617acaec6452a4954b53a1b815c7110611862bf3efc2697d0cd107f/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'Contact',
        columns: [
          col('contact_id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('contact_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('contact_value', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('customer_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('is_primary', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('normalized_value', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['contact_id']),
          checkExpression(
            'Contact_contact_type_check_501e63b2',
            sql`"contact_type" IN ('EMAIL', 'PHONE')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Customer',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('customer_id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reference', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('ACTIVE'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['customer_id']),
          checkExpression(
            'Customer_status_check_ee520df2',
            sql`"status" IN ('ACTIVE', 'INACTIVE')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'Request',
        columns: [
          col('assigned_staff_id', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('client_request_id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by_staff_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('customer_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('due_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('location_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('priority', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('request_id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('request_ref', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('resolution_notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('resolved_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('sla_hours', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('NEW'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['request_id']),
          checkExpression(
            'Request_priority_check_e48ec53a',
            sql`"priority" IN ('URGENT', 'NORMAL', 'LOW')`,
          ),
          checkExpression(
            'Request_status_check_0c06f75a',
            sql`"status" IN ('NEW', 'TRIAGED', 'ASSIGNED', 'RESOLVED', 'CLOSED')`,
          ),
          checkExpression(
            'request_priority_sla_check_5109d1dd',
            sql`(priority = 'URGENT' AND sla_hours = 4) OR (priority = 'NORMAL' AND sla_hours = 24) OR (priority = 'LOW' AND sla_hours = 72)`,
          ),
          checkExpression(
            'request_resolution_notes_check_579bd5d7',
            sql`status NOT IN ('RESOLVED', 'CLOSED') OR (resolution_notes IS NOT NULL AND length(trim(resolution_notes)) > 0)`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'RequestEvent',
        columns: [
          col('actor_staff_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('event_id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('event_notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('event_type', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('from_status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('request_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('to_status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('work_minutes', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['event_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'ServiceLocation',
        columns: [
          col('address', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('contact_name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('contact_phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('customer_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('label', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('location_id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['location_id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'Staff',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('staff_id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('staff_ref', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['staff_id']),
          checkExpression(
            'Staff_role_check_906f092d',
            sql`"role" IN ('INTAKE', 'COORDINATOR', 'TECHNICIAN')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'User',
        columns: [
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('is_active', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('password_hash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('user_id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['user_id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Customer',
        constraint: 'Customer_reference_key',
        columns: ['reference'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Request',
        constraint: 'Request_client_request_id_key',
        columns: ['client_request_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Request',
        constraint: 'Request_request_ref_key',
        columns: ['request_ref'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ServiceLocation',
        constraint: 'ServiceLocation_location_id_customer_id_key',
        columns: ['location_id', 'customer_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Staff',
        constraint: 'Staff_staff_ref_key',
        columns: ['staff_ref'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Staff',
        constraint: 'Staff_user_id_key',
        columns: ['user_id'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'User',
        constraint: 'User_email_key',
        columns: ['email'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Contact',
        index: 'Contact_customer_id_idx_e16dfa6b',
        columns: ['customer_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Request',
        index: 'Request_assigned_staff_id_idx_ce429edc',
        columns: ['assigned_staff_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Request',
        index: 'Request_assigned_staff_status_idx_2e1eda85',
        columns: ['assigned_staff_id', 'status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Request',
        index: 'Request_created_by_staff_id_idx_5f13f382',
        columns: ['created_by_staff_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Request',
        index: 'Request_customer_id_idx_e16dfa6b',
        columns: ['customer_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Request',
        index: 'Request_location_id_customer_id_idx_332f7511',
        columns: ['location_id', 'customer_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Request',
        index: 'Request_status_due_at_idx_4934f71d',
        columns: ['status', 'due_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RequestEvent',
        index: 'RequestEvent_actor_staff_id_idx_8aed14bd',
        columns: ['actor_staff_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'RequestEvent',
        index: 'RequestEvent_request_id_idx_0aa129e0',
        columns: ['request_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ServiceLocation',
        index: 'ServiceLocation_customer_id_idx_e16dfa6b',
        columns: ['customer_id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Contact',
        foreignKey: {
          name: 'Contact_customer_id_fkey',
          columns: ['customer_id'],
          references: { schema: 'public', table: 'Customer', columns: ['customer_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Request',
        foreignKey: {
          name: 'Request_assigned_staff_id_fkey',
          columns: ['assigned_staff_id'],
          references: { schema: 'public', table: 'Staff', columns: ['staff_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Request',
        foreignKey: {
          name: 'Request_created_by_staff_id_fkey',
          columns: ['created_by_staff_id'],
          references: { schema: 'public', table: 'Staff', columns: ['staff_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Request',
        foreignKey: {
          name: 'Request_customer_id_fkey',
          columns: ['customer_id'],
          references: { schema: 'public', table: 'Customer', columns: ['customer_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Request',
        foreignKey: {
          name: 'Request_location_id_customer_id_fkey',
          columns: ['location_id', 'customer_id'],
          references: {
            schema: 'public',
            table: 'ServiceLocation',
            columns: ['location_id', 'customer_id'],
          },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RequestEvent',
        foreignKey: {
          name: 'RequestEvent_actor_staff_id_fkey',
          columns: ['actor_staff_id'],
          references: { schema: 'public', table: 'Staff', columns: ['staff_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'RequestEvent',
        foreignKey: {
          name: 'RequestEvent_request_id_fkey',
          columns: ['request_id'],
          references: { schema: 'public', table: 'Request', columns: ['request_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ServiceLocation',
        foreignKey: {
          name: 'ServiceLocation_customer_id_fkey',
          columns: ['customer_id'],
          references: { schema: 'public', table: 'Customer', columns: ['customer_id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Staff',
        foreignKey: {
          name: 'Staff_user_id_fkey',
          columns: ['user_id'],
          references: { schema: 'public', table: 'User', columns: ['user_id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
