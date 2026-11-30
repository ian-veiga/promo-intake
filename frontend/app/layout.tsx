import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Promo Intake",
  description: "Envio e validação da planilha semanal de promoções.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body className="bg-slate-50 text-slate-900 antialiased">{children}</body>
    </html>
  );
}
