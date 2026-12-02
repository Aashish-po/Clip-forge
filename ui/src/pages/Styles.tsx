import { Navigate, useLocation } from "react-router-dom";

/** Preserve old Styles links after moving the designer into the Editor. */
export default function Styles() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.set("tab", "styles");
  return (
    <Navigate
      replace
      to={{
        pathname: "/app/studio",
        search: params.toString(),
        hash: location.hash,
      }}
    />
  );
}
