This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Releasing to Production

Merging into `main` does not change the live site: `vercel.json` switches off automatic deployments for `main`. To release:

1. Merge the pull request into `main` and apply the database changes that it needs.
2. In Vercel, open Deployments and find the newest preview of the merged pull request. Its code must be the same as `main`.
3. Open its menu and choose Promote to Production. Vercel builds it again with the Production settings.

If the release causes a problem, use Instant Rollback in Vercel. It does not undo database changes.
