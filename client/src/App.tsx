import { Navigate, Route, Routes } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import ClassroomPage from "./pages/ClassroomPage";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LoginPage />} />
      <Route path="/classroom/:channelName" element={<ClassroomPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
