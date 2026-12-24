import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availabilityFor, isHouseboatName, travelDates } from '../src/services/marketplace/availability';

const now = new Date('2027-01-02T18:45:00Z'); // Jan 3 in Kashmir
const dates = travelDates('2027-01-03','2027-01-06',now)!;
const rows = dates.map((date,i)=>({
  resourceKey:'HOTEL:1:STANDARD',allotmentDate:date,isBlocked:false,
  totalUnits:5,bookedUnits:i === 1 ? 2 : 0,heldUnits:1,
}));

test('dates in Kashmir exclude checkout and reject invalid or excessive stays', () => {
  assert.equal(dates.length,3);
  assert.equal(dates.at(-1)?.toISOString(),'2027-01-05T00:00:00.000Z');
  assert.equal(travelDates('2027-01-02',undefined,now),null);
  assert.equal(travelDates('2027-02-30',undefined,now),null);
  assert.equal(travelDates(undefined,'2027-03-15',now),null);
  assert.equal(travelDates('2027-02-10','2027-02-10',now),null);
  assert.equal(travelDates('2027-01-03','2027-04-03',now),null);
  assert.deepEqual(travelDates(),[]);
});
test('available units reflect the least free night, holds and blocked dates', () => {
  assert.equal(availabilityFor(dates,rows)('HOTEL','1',1),2);
  assert.equal(availabilityFor(dates,rows)('HOTEL','1',1,['2027-01-04']),0);
  assert.equal(availabilityFor(dates,rows)('HOTEL','1',1,['2027-01-06']),2);
  assert.equal(availabilityFor(dates,[...rows,{...rows[1],isBlocked:true}])('HOTEL','1',1),0);
  assert.equal(availabilityFor(dates,rows.slice(0,2))('HOTEL','1',1),null);
  assert.equal(availabilityFor(dates,rows.slice(0,2))('HOTEL','1',3),2);
  assert.equal(availabilityFor(dates,rows)('LISTING','1',1),null);
  const room = {...rows[0],resourceKey:'HOTEL:1:KING'};
  assert.equal(availabilityFor(dates,[...rows,room])('HOTEL','1',1,[],'King'),null);
});
test('ordinary homestays are distinct from houseboats', () => {
  assert.ok(isHouseboatName('Heritage houseboats'));
  assert.ok(isHouseboatName('HOUSE_BOAT'));
  assert.equal(isHouseboatName('Homestay','Lake View House'),false);
});
