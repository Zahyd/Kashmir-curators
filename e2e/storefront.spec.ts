import { test, expect } from '@playwright/test';

// Block service workers here so page.route() deterministically holds the
// deferred Pahalgam image request during the 2560 loading-placeholder check.
test.use({ reducedMotion: 'reduce', serviceWorkers: 'block' });
test.beforeEach(async ({page}) => {
  await page.route(/https:\/\/(fonts\.(googleapis|gstatic)\.com|images\.unsplash\.com)\//, route => route.fulfill({status:200,body:''}));
});
for (const [width,height] of [[375,812],[768,1024],[1280,800],[1440,900],[2560,1440]]) {
  test(`storefront ${width}`,async ({ page }) => {
    await page.setViewportSize({width,height});
    // The wide baseline includes Pahalgam's loading background. Exercise
    // that state explicitly, then load the real photo and check its layout.
    const wide = width === 2560;
    const photo = page.locator('.kc-places img').nth(2);
    let releasePhoto!: () => void;
    const pending = new Promise<void>(resolve => { releasePhoto = resolve; });
    if (wide) {
      await page.route(/\/images\/kashmir\/meadow-\d+\.(avif|webp)$/, async route => {
        await pending;
        await route.continue();
      });
    }
    try {
      await page.goto('/', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('tab')).toHaveCount(7);
      await page.locator('.kc-hero img').evaluate((img:HTMLImageElement) => img.decode());
      if (wide) {
        await page.locator('.kc-places img').evaluateAll(images =>
          Promise.all(images.slice(0, 2).map(image => (image as HTMLImageElement).decode())));
      }
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await expect(page).toHaveScreenshot(`home-${width}.png`,{animations:'disabled',maxDiffPixelRatio:.003});
    } finally {
      releasePhoto();
    }
    if (wide) {
      const bounds = await photo.boundingBox();
      await photo.evaluate((image: HTMLImageElement) => image.decode());
      await expect(photo).toBeInViewport();
      expect(await photo.boundingBox()).toEqual(bounds);
    }
    await page.getByRole('button',{name:'Next season'}).click();
    await expect(page.locator('.kc-controls')).toContainText('Tulip Garden');
    await page.getByRole('tab',{name:'Houseboats'}).click();
    await page.getByRole('button',{name:/Guests & rooms/i}).click();
    await page.getByRole('button',{name:'+ Rooms',exact:true}).click();
    await page.getByRole('button',{name:'Done',exact:true}).click();
    await page.getByRole('button',{name:'Search',exact:true}).click();
    await expect(page).toHaveURL(/tab=stays&category=houseboat.*rooms=2/);
    await expect(page.getByRole('tab',{name:'Houseboats'})).toHaveAttribute('aria-selected','true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('keyboard autocomplete, recent searches and search preferences',async ({page})=>{
  await page.goto('/');
  const input = page.getByRole('combobox',{name:'Destination'});
  await input.fill('Gulm');
  await expect(page.getByRole('option',{name:/Gulmarg/}).first()).toBeVisible();
  await input.press('ArrowDown');
  await input.press('Enter');
  await expect(input).toHaveValue('Gulmarg');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  await expect(page).toHaveURL(/destination=Gulmarg/);
  await page.goto('/');
  await input.focus();
  await expect(page.getByRole('option',{name:/Gulmarg.*Recent/})).toBeVisible();
  await input.press('Escape');
  await page.getByRole('tab',{name:'Stays'}).press('End');
  await expect(page.getByRole('tab',{name:'Packages'})).toHaveAttribute('aria-selected','true');
  await page.getByRole('button',{name:/Language & display currency/}).click();
  await page.getByRole('menuitem',{name:/हिन्दी/}).click();
  await expect(page.getByRole('tab',{name:'पैकेज'})).toBeVisible();
});

test('the planner sends reordered days and party size for a real quote',async ({page})=>{
  await page.goto('/planner?destination=Gulmarg&adults=3&children=1');
  await page.getByRole('button',{name:/Add a day/}).click();
  await page.getByLabel('Destination',{exact:true}).last().fill('Pahalgam');
  await page.getByRole('button',{name:'Move day 2 up'}).click();
  await page.getByRole('button',{name:'Review quote request'}).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByLabel('Adults')).toHaveValue('3');
  await expect(modal.getByLabel('Children')).toHaveValue('1');
  await expect(modal.getByLabel('Trip notes')).toHaveValue(/^Day 1: Pahalgam\nDay 2: Gulmarg/);
  await modal.getByLabel('Full name').fill('Planner Guest');
  await modal.getByLabel('Phone').fill('+919876501246');
  await modal.getByRole('checkbox',{name:/I consent/}).check();
  const sent = page.waitForResponse(res=>res.url().includes('/marketplace/quotes/request') && res.request().method()==='POST');
  await modal.getByRole('button',{name:'Send request'}).click();
  expect((await sent).status()).toBe(201);
  await expect(modal.getByText('Quote request sent')).toBeVisible();
});

test('a payment return cannot confirm a booking without server verification',async ({page})=>{
  let payment: 'waiting' | 'review' | 'confirmed' = 'waiting';
  await page.route('**/inquiries/public/booking-test',route=>route.fulfill({json:{
    id:'booking-test',customerName:'Test Traveller',destination:'Srinagar',duration:'4 days',travelers:'2 Adults',
    createdAt:'2026-01-01T00:00:00Z',netPrice:12500,depositInr:5000,
    leadStage:payment === 'confirmed'?'CONFIRMED':'PAYMENT_PENDING',
    bookingStatus:payment === 'confirmed'?'confirmed':null,canPay:payment === 'waiting',paymentUnderReview:payment === 'review',
  }}));
  await page.goto('/itinerary/booking-test?payment=success');
  await expect(page.getByText(/Waiting for payment verification/)).toBeVisible();
  await expect(page.getByText('Booking confirmed.')).toHaveCount(0);
  await expect(page.getByRole('button',{name:/Pay deposit/})).toHaveCount(0);
  payment = 'review';
  await page.getByRole('button',{name:'Check status'}).click();
  await expect(page.getByText(/checking a payment for this trip/)).toBeVisible();
  await page.goto('/itinerary/booking-test');
  await expect(page.getByText(/checking a payment for this trip/)).toBeVisible();
  await expect(page.getByRole('button',{name:/Pay deposit|Pay in full/})).toHaveCount(0);
  payment = 'confirmed';
  await page.getByRole('button',{name:'Check status'}).click();
  await expect(page.getByText('Booking confirmed.')).toBeVisible();
});
