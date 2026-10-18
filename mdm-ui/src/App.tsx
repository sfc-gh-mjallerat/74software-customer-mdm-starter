import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import CustomerList from './pages/CustomerList';
import ProductList from './pages/ProductList';
import DataQuality from './pages/DataQuality';
import Workflows from './pages/Workflows';
import MatchMerge from './pages/MatchMerge';
import AuditTrail from './pages/AuditTrail';
import Hierarchy from './pages/Hierarchy';
import Analyst from './pages/Analyst';
import GoldenRecords from './pages/GoldenRecords';
import Intake from './pages/Intake';
import Approvals from './pages/Approvals';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/intake" element={<Intake />} />
        <Route path="/approvals" element={<Approvals />} />
        <Route path="/customers" element={<CustomerList />} />
        <Route path="/products" element={<ProductList />} />
        <Route path="/data-quality" element={<DataQuality />} />
        <Route path="/workflows" element={<Workflows />} />
        <Route path="/match-merge" element={<MatchMerge />} />
        <Route path="/audit" element={<AuditTrail />} />
        <Route path="/hierarchy" element={<Hierarchy />} />
        <Route path="/golden" element={<GoldenRecords />} />
        <Route path="/analyst" element={<Analyst />} />
      </Route>
    </Routes>
  );
}
