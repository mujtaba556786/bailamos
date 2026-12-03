import type { Metadata } from "next";
import { MenuBookContent, bookMetadata } from "../../speisekarte-buch/page";

export const metadata: Metadata = bookMetadata("en");
export default function EnglishMenuBook() { return <MenuBookContent locale="en" />; }
