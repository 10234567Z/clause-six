import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div className="wrap lead">
      <p className="kicker">404 / Missing page</p>
      <h1>We can’t find this page.</h1>
      <Link className="btn" href="/">
        <ArrowLeft size={18} /> Clause Six home
      </Link>
    </div>
  );
}
