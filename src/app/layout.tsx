import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tử số — Phân tích học tập CNTT",
  description:
    "Khám phá kết quả học tập và các yếu tố liên quan đến thành tích sinh viên Khoa CNTT, Trường Đại học Thăng Long.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
