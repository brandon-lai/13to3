import { createCn } from "cn/config"

// Class merging that knows the theme's own font-size steps (app/globals.css). Without them it
// takes `text-body-sm` and `text-unit` for colours: next to a colour class it drops one of the
// two, and a button loses either its size or its text colour.
export const cn = createCn({
  extend: { classGroups: { "font-size": [{ text: ["body-sm", "unit"] }] } },
})
