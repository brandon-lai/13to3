import type { Metadata, Viewport } from "next"
import { Archivo } from "next/font/google"

import "./globals.css"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

const archivo = Archivo({
  subsets: ["latin"],
  variable: "--font-archivo",
  axes: ["wdth"],
  display: "swap",
})

const site =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000")

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: {
    default: "Thirteen to Three: so you think you can catch a rocket?",
    template: "%s – Thirteen to Three",
  },
  description:
    "Fly a 70 m rocket booster home from 96 km and set it in the tower's arms, on physics checked against a real catch's webcast telemetry. Free, in the browser.",
  applicationName: "Thirteen to Three",
  openGraph: {
    type: "website",
    siteName: "Thirteen to Three",
    title: "So you think you can catch a rocket?",
    description:
      "Bring the booster home from 96 km and land it in the tower's arms. Real engines, real fuel limits, real winds.",
  },
  twitter: {
    card: "summary_large_image",
    title: "So you think you can catch a rocket?",
    description:
      "Bring the booster home from 96 km and land it in the tower's arms.",
  },
}

export const viewport: Viewport = {
  themeColor: "#070e18",
  colorScheme: "dark",
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={cn("antialiased", archivo.variable)}>
      <body>
        <TooltipProvider delay={700}>{children}</TooltipProvider>
        <Toaster position="top-center" />
      </body>
    </html>
  )
}
