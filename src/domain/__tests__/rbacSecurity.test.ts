import { describe, expect, it } from 'vitest';
import {
  CORE_5_ROLES,
  ROLE_LABELS,
  canAccessModule,
  canApproveShipmentProfit,
  hasPermission,
} from '../rbac';

describe('Sunrise 5-Tier RBAC & Maker-Checker Security Regressions', () => {
  it('defines the official 5-tier hierarchy in strict descending tier order', () => {
    expect(CORE_5_ROLES).toEqual([
      'super_admin',
      'executive_director',
      'sales_manager',
      'pricing_ops',
      'sales_executive',
    ]);
    const tiers = CORE_5_ROLES.map((r) => ROLE_LABELS[r].tier);
    expect(tiers).toEqual([5, 4, 3, 2, 1]);
  });

  it('grants Admin (Tier 5) full governance across every module', () => {
    expect(hasPermission('super_admin', 'admin:manage')).toBe(true);
    expect(hasPermission('super_admin', 'pricing:write')).toBe(true);
    expect(hasPermission('super_admin', 'quotation:approve')).toBe(true);
    expect(hasPermission('super_admin', 'finance:write')).toBe(true);
    expect(canAccessModule('super_admin', 'admin')).toBe(true);
    expect(canAccessModule('super_admin', 'finance')).toBe(true);
  });

  it('grants CEO (Tier 4) BI, Finance view, Audit view, and Profit approval but blocks Admin/Pricing edits', () => {
    expect(hasPermission('executive_director', 'bi:view')).toBe(true);
    expect(hasPermission('executive_director', 'finance:view')).toBe(true);
    expect(hasPermission('executive_director', 'audit:view')).toBe(true);
    expect(hasPermission('executive_director', 'profit:approve')).toBe(true);
    expect(hasPermission('executive_director', 'admin:manage')).toBe(false);
    expect(hasPermission('executive_director', 'pricing:write')).toBe(false);
    expect(canAccessModule('executive_director', 'admin')).toBe(true);
    expect(canAccessModule('executive_director', 'finance')).toBe(true);
  });

  it('grants Sale Manager (Tier 3) CRM, Quotation approval & BI, but blocks Pricing write, Finance & Admin', () => {
    expect(hasPermission('sales_manager', 'crm:write')).toBe(true);
    expect(hasPermission('sales_manager', 'quotation:approve')).toBe(true);
    expect(hasPermission('sales_manager', 'bi:view')).toBe(true);
    expect(hasPermission('sales_manager', 'pricing:write')).toBe(false);
    expect(hasPermission('sales_manager', 'finance:view')).toBe(false);
    expect(hasPermission('sales_manager', 'admin:manage')).toBe(false);
    expect(canAccessModule('sales_manager', 'bi')).toBe(true);
    expect(canAccessModule('sales_manager', 'finance')).toBe(false);
    expect(canAccessModule('sales_manager', 'admin')).toBe(false);
  });

  it('grants Pricing (Tier 2) exclusive Cost rate writes & Shipments, with read-only Quotations', () => {
    expect(hasPermission('pricing_ops', 'pricing:write')).toBe(true);
    expect(hasPermission('pricing_ops', 'shipment:write')).toBe(true);
    expect(hasPermission('pricing_ops', 'quotation:view')).toBe(true);
    expect(hasPermission('pricing_ops', 'quotation:write')).toBe(false);
    expect(hasPermission('pricing_ops', 'quotation:approve')).toBe(false);
    expect(canAccessModule('pricing_ops', 'finance')).toBe(false);
    expect(canAccessModule('pricing_ops', 'bi')).toBe(false);
    expect(canAccessModule('pricing_ops', 'admin')).toBe(false);
  });

  it('restricts Sales Executive (Tier 1) from Finance, BI, Profit Approval, Pricing write, and Admin', () => {
    expect(hasPermission('sales_executive', 'crm:write')).toBe(true);
    expect(hasPermission('sales_executive', 'quotation:write')).toBe(true);
    expect(hasPermission('sales_executive', 'pricing:write')).toBe(false);
    expect(hasPermission('sales_executive', 'quotation:approve')).toBe(false);
    expect(hasPermission('sales_executive', 'finance:view')).toBe(false);
    expect(hasPermission('sales_executive', 'profit:approve')).toBe(false);
    expect(hasPermission('sales_executive', 'admin:manage')).toBe(false);
    expect(canAccessModule('sales_executive', 'finance')).toBe(false);
    expect(canAccessModule('sales_executive', 'bi')).toBe(false);
    expect(canAccessModule('sales_executive', 'admin')).toBe(false);
  });

  it('grants Finance Controller AR/AP and Profit Approval but blocks System Admin', () => {
    expect(hasPermission('finance_controller', 'finance:write')).toBe(true);
    expect(hasPermission('finance_controller', 'profit:approve')).toBe(true);
    expect(hasPermission('finance_controller', 'audit:view')).toBe(true);
    expect(hasPermission('finance_controller', 'admin:manage')).toBe(false);
  });

  it('enforces Maker-Checker policy preventing self-approval on shipment profit', () => {
    const execDirector = { id: 'usr-dir', role: 'executive_director' as const };
    const selfCheck = canApproveShipmentProfit(execDirector, 'usr-dir', true);
    expect(selfCheck.allowed).toBe(false);
    expect(selfCheck.reason).toContain('Maker-checker');

    const independentCheck = canApproveShipmentProfit(execDirector, 'usr-se', true);
    expect(independentCheck.allowed).toBe(true);
  });

  it('blocks unauthorized roles from profit approval even when Maker-Checker is off', () => {
    const salesRep = { id: 'usr-se', role: 'sales_executive' as const };
    const result = canApproveShipmentProfit(salesRep, 'usr-sm', false);
    expect(result.allowed).toBe(false);
  });
});
