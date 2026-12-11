import { expect, test } from "./fixtures";

test("모바일 복사 옵션이 열려 있어도 여행 전체 링크를 공유할 수 있다", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/traveler/travel/1?routeDay=2026-05-17&copyDay=2026-05-17&copyDate=2027-05-11#copy-plan");
  await page.getByRole("button", { name: "여행 공유", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(new URL("/traveler/travel/1", page.url()).href);
  await expect(page.getByLabel("새 출발일")).toHaveValue("2027-05-11");
});

test("큰 글씨에서도 모바일 일정 복사 입력란과 버튼이 화면 안에 표시된다", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/traveler/travel/1");
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  const form = page.locator("#copy-plan");
  await form.getByRole("button", { name: /내 계획으로 복사/ }).click();
  await form.getByLabel("가져올 코스").selectOption({ index: 1 });
  for (const control of [page.getByRole("link", { name: "경로와 일정 보기" }), form.getByLabel("가져올 코스"), form.getByLabel("새 출발일"), form.getByRole("link", { name: "가입하고 계속" }), form.getByRole("link", { name: "로그인하고 계속" })]) {
    const bounds = (await control.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    await control.click({ trial: true });
  }
});

test("공개 여행 기록을 읽고 모바일에서 세로 일정과 사진을 탐색한다", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/traveler/travel/1");
  await expect(page.getByRole("heading", { name: "Taipei, again." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "일정과 동선" })).toBeVisible();
  await expect(page.locator(".travel-itinerary__list")).toContainText("DAY 01");
  await expect(page.locator(".travel-gallery li")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "샘플 여행자님의 여행 기록" })).toBeVisible();
  await expect(page.getByRole("button", { name: /내 계획으로 복사/ })).toBeVisible();
  await expect(page.locator(".shared-itinerary-save__note")).toContainText("사진·예약·예산은 포함하지 않습니다");
  await expect(page.getByRole("button", { name: "여행 공유" })).toBeVisible();
  await expect(page.locator("meta[property='og:type']")).toHaveAttribute("content", "article");
  await expect(page.locator("link[rel='canonical']")).toHaveAttribute("href", /\/traveler\/travel\/1$/);

  await page.getByRole("button", { name: "여행 공유" }).click();
  await expect(page.locator(".journey-share").filter({ has: page.getByRole("button", { name: "여행 공유", exact: true }) }).getByRole("status")).toContainText("여행 링크를 복사했습니다");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("/traveler/travel/1");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "방문 순서 보기", exact: true }).click();
  const itinerarySection = page.getByRole("complementary", { name: "방문 장소 일정" });
  await expect(itinerarySection).toBeFocused();
  await expect.poll(async () => (await itinerarySection.boundingBox())!.y).toBeGreaterThanOrEqual(56);
  const lastPlace = page.locator(".travel-itinerary__list button").last();
  await lastPlace.click();
  await expect(lastPlace).toHaveAttribute("aria-current", "step");
  await page.getByRole("link", { name: "지도 보기", exact: true }).click();
  await expect(page.locator(".travel-route-map-shell")).toBeFocused();
  await expect.poll(async () => (await page.locator(".travel-route-map-shell").boundingBox())!.y).toBeGreaterThanOrEqual(56);
  await expect(lastPlace).toHaveAttribute("aria-current", "step");
  const mobileLayout = await page.evaluate(() => {
    const itinerary = document.querySelector<HTMLElement>(".travel-itinerary__list");
    const gallery = document.querySelector<HTMLElement>(".travel-gallery");
    return {
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      itineraryScrollable: Boolean(itinerary && itinerary.scrollWidth > itinerary.clientWidth),
      galleryScrollable: Boolean(gallery && gallery.scrollWidth > gallery.clientWidth),
    };
  });
  expect(mobileLayout.documentWidth).toBeLessThanOrEqual(mobileLayout.viewportWidth + 1);
  expect(mobileLayout.itineraryScrollable).toBeFalsy();
  expect(mobileLayout.galleryScrollable).toBeTruthy();
  expect(pageErrors).toEqual([]);
});
