import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Auth from './pages/Auth';
import Tasks from './pages/Tasks';
export default function App() {
  return (<BrowserRouter><Routes><Route path="/auth" element={<Auth />} /><Route path="/" element={<Tasks />} /></Routes></BrowserRouter>);
}
