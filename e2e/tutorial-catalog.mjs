/** Open the topic containing a lesson through the catalog's own disclosure button. */
export async function chooseLesson(page, id) {
  const card = page.locator(`.lessonCard action-card[data-lesson="${id}"]`);
  const topic = page
    .locator('.lessonCard collapsible-subsection')
    .filter({ has: page.locator(`action-card[data-lesson="${id}"]`) });
  const heading = topic.locator('.panel-header__toggle');
  if ((await heading.getAttribute('aria-expanded')) !== 'true') await heading.click();
  await card.locator('button').click();
}
