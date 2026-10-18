import test from 'node:test';
import assert from 'node:assert/strict';
import { cascadePair, cascadeAgainstStock, normalizeId, normalizeName } from '../mdm-api/src/cascade.ts';
import { FIELD_ROUTING } from '../mdm-api/src/routes/axway.ts';

const existing = { id: 'existing', golden_id: 'GR-000001', legal_name: 'Example Meridian SA', duns_number: '123456789', tax_id: 'FR123456789', siren: 'REG123' };
test('DUNS wins without adding lower-priority scores', () => {
  const result = cascadePair({ ...existing, id: 'incoming' }, existing);
  assert.equal(result.rule, 'DUNS'); assert.equal(result.confidence, 100); assert.equal(result.evaluations.length, 1);
});
test('missing DUNS falls through to normalised VAT', () => {
  const result = cascadePair({ legal_name: 'Other', tax_id: 'fr 123-456.789' }, existing);
  assert.equal(result.rule, 'VAT'); assert.equal(result.confidence, 80);
});
test('conflicting DUNS also falls through as specified', () => {
  assert.equal(cascadePair({ ...existing, duns_number: '987654321' }, existing).rule, 'VAT');
});
test('registration is evaluated after VAT', () => {
  const result = cascadePair({ legal_name: 'Other', siren: 'REG/123' }, existing);
  assert.equal(result.rule, 'REG_NO'); assert.equal(result.confidence, 80);
});
test('name fallback is always labelled 20, not a probability', () => {
  const result = cascadePair({ legal_name: 'Example Meridian S.A.' }, existing);
  assert.equal(result.rule, 'NAME'); assert.equal(result.confidence, 20);
});
test('unknown account has no candidate', () => {
  const outcome = cascadeAgainstStock({ legal_name: 'ZXQ Unrelated Enterprise' }, [existing]);
  assert.equal(outcome.result.rule, 'NONE'); assert.equal(outcome.candidate, null);
});
test('DUNS candidate outranks an earlier VAT candidate', () => {
  const outcome = cascadeAgainstStock(existing, [
    { ...existing, id: 'vat', golden_id: 'GR-VAT', duns_number: null },
    { ...existing, id: 'duns', golden_id: 'GR-DUNS', tax_id: null },
  ]);
  assert.equal(outcome.candidate?.golden_id, 'GR-DUNS');
});
test('stock scan does not match a row with itself', () => {
  assert.equal(cascadeAgainstStock(existing, [existing]).result.rule, 'NONE');
});
test('identifier and name normalisation handle empty inputs', () => {
  assert.equal(normalizeId(' - / . '), null);
  assert.equal(normalizeName('Éxample, Ltd.'), 'example');
});
test('Account Name ownership is Finance', () => assert.equal(FIELD_ROUTING.legal_name.approver, 'FINANCE'));
test('Company Size ownership is Sales', () => assert.equal(FIELD_ROUTING['extended_attrs.company_size'].approver, 'SALES'));
