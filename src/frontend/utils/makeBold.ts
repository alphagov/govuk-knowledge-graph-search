import escapeHtml from 'escape-html'

export const makeBold = (text: string, includeMarkup: boolean) =>
  includeMarkup
    ? `<span class="govuk-!-font-weight-bold">${escapeHtml(text)}</span>`
    : `"${escapeHtml(text)}"`
